"""Orchestration: accept events, hand runs to the RunManager, apply reviewer decisions."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import InvestigationStep
from app.database.repository import (
    add_audit_event,
    create_event_image,
    create_inspection_event,
    create_investigation,
    get_investigation,
    get_image_for_event,
    get_investigation_by_event,
    get_ticket_for_investigation,
    list_forks,
    list_investigations,
)
from app.graph.routing import MAX_REVISIONS
from app.observability.ids import trace_id_for
from app.observability.metrics import APPROVAL_WAIT, exemplar
from app.observability.tracing import trace_url
from app.schemas.decision import DecisionRequest, DecisionResponse
from app.schemas.event import InspectionEventCreate
from app.services.run_manager import RunManager
from app.services.vision import decode_upload, image_summary

logger = logging.getLogger(__name__)


def accept_event(session: Session, payload: InspectionEventCreate) -> dict[str, Any]:
    """Store the event and create its investigation. Does not run the graph.

    Idempotent on event_id: an event that already has an investigation returns it with
    `created=False`. When `created` is True the result carries `initial_state`, and the
    caller starts the run with `RunManager.start` (see `submit_event`).
    """
    # Phase 11: check an inbound image before anything is stored (ValueError -> 422).
    image = decode_upload(payload.image) if payload.image else None
    event, created = create_inspection_event(session, payload)
    existing_inv = get_investigation_by_event(session, event.event_id)
    if existing_inv is not None:
        session.commit()
        return {
            "event_id": event.event_id,
            "investigation_id": existing_inv.investigation_id,
            "thread_id": existing_inv.thread_id,
            "status": existing_inv.status,
            "message": "Existing investigation returned (idempotent replay).",
            "created": False,
        }

    investigation = create_investigation(session, event_id=event.event_id)
    state_event = payload.model_dump(mode="json", exclude={"image"})
    if image is not None:
        # The run state and its checkpoints keep only the id, not the base64.
        row = create_event_image(session, event_id=event.event_id, data=image[0], content_type=image[1])
        state_event["image_id"] = row.image_id
    add_audit_event(
        session,
        investigation_id=investigation.investigation_id,
        node_name="api",
        action="event_received",
        details={"event_id": event.event_id, "new_event": created},
    )
    session.commit()
    return {
        "event_id": event.event_id,
        "investigation_id": investigation.investigation_id,
        "thread_id": investigation.thread_id,
        "status": investigation.status,
        "message": "Investigation accepted and running; follow it on the stream URL.",
        "created": True,
        "initial_state": {
            "event": state_event,
            "investigation_id": investigation.investigation_id,
            "thread_id": investigation.thread_id,
            "errors": [],
        },
    }


def submit_event(session: Session, payload: InspectionEventCreate, manager: RunManager) -> dict[str, Any]:
    """Accept an event and, if it is new, start its run in the background."""
    result = accept_event(session, payload)
    if result["created"]:
        manager.start(result["investigation_id"], result["thread_id"], result.pop("initial_state"))
    return result


async def apply_decision(
    session: Session,
    investigation_id: str,
    decision: DecisionRequest,
    manager: RunManager,
) -> DecisionResponse:
    """Resume a paused graph thread with an approve / reject / revise decision.

    Idempotent for approved and rejected. The resumed run is short (create the ticket
    and queue the notification, or draft a revision), so this waits for it; its steps
    still stream to subscribers. `shield` keeps the run going if the client disconnects.
    """
    inv = get_investigation(session, investigation_id)
    if inv is None:
        raise LookupError(f"Investigation not found: {investigation_id}")
    if inv.parent_investigation_id:
        raise ValueError(
            f"Investigation {investigation_id} is a fork (a what-if run); decide on the original "
            f"{inv.parent_investigation_id} instead."
        )

    if inv.status in {"approved", "rejected"}:
        ticket = get_ticket_for_investigation(session, investigation_id)
        return DecisionResponse(
            investigation_id=investigation_id,
            status=inv.status,
            ticket_id=ticket.ticket_id if ticket else None,
            message="Decision already recorded; returning existing outcome.",
        )

    if inv.status != "awaiting_approval" or manager.is_active(investigation_id):
        raise ValueError(
            f"Investigation {investigation_id} is not awaiting approval "
            f"(status={inv.status})."
        )
    if decision.decision == "revise" and (inv.revision_count or 0) >= MAX_REVISIONS:
        raise ValueError(
            f"Investigation {investigation_id} already used its {MAX_REVISIONS} revisions; "
            "approve or reject it."
        )

    resume_payload: dict[str, Any] = {
        "decision": decision.decision,
        "reviewer": decision.reviewer,
        "comment": decision.comment,
    }
    if decision.ticket_draft is not None:
        resume_payload["ticket_draft"] = decision.ticket_draft.model_dump(exclude_none=True)
    paused_at = session.scalar(
        select(InvestigationStep.ts)
        .where(InvestigationStep.investigation_id == investigation_id, InvestigationStep.kind == "interrupt")
        .order_by(InvestigationStep.seq.desc())
        .limit(1)
    )
    if paused_at is not None:
        wait = (datetime.now(UTC).replace(tzinfo=None) - paused_at).total_seconds()
        APPROVAL_WAIT.labels(decision=decision.decision).observe(max(wait, 0.0), exemplar=exemplar(trace_id_for(investigation_id)))
        logger.info(
            "review decision", extra={"investigation_id": investigation_id, "decision": decision.decision, "wait_s": round(wait, 1)}
        )
    status = await asyncio.shield(manager.resume(investigation_id, inv.thread_id, resume_payload))
    if status == "failed":
        raise RuntimeError(f"Resuming investigation {investigation_id} failed; see its audit log.")

    session.expire_all()
    inv = get_investigation(session, investigation_id)
    assert inv is not None
    ticket = get_ticket_for_investigation(session, investigation_id)
    message = {
        "approved": "Approved as edited; ticket created." if decision.ticket_draft else "Approved; ticket created.",
        "rejected": "Rejected; no ticket created.",
        "revise": "Revision requested; a new draft is awaiting review.",
    }[decision.decision]
    return DecisionResponse(
        investigation_id=investigation_id,
        status=inv.status,
        ticket_id=ticket.ticket_id if ticket else None,
        message=message,
    )


async def apply_label(
    session: Session, investigation_id: str, label: str, labeller: str, manager: RunManager
) -> dict[str, Any]:
    """Phase 11: resume an investigation paused in the labelling queue with a person's label.

    A fork can be labelled too: its run continues, but the shared image row keeps the
    original's label (a what-if run does not change shared records).
    """
    inv = get_investigation(session, investigation_id)
    if inv is None:
        raise LookupError(f"Investigation not found: {investigation_id}")
    if inv.status != "awaiting_label" or manager.is_active(investigation_id):
        raise ValueError(f"Investigation {investigation_id} is not waiting for a label (status={inv.status}).")
    status = await asyncio.shield(manager.resume(investigation_id, inv.thread_id, {"label": label, "labeller": labeller}))
    if status == "failed":
        raise RuntimeError(f"Resuming investigation {investigation_id} failed; see its audit log.")
    return {"investigation_id": investigation_id, "status": status, "label": label}


def investigation_detail(session: Session, investigation_id: str) -> dict[str, Any]:
    inv = get_investigation(session, investigation_id)
    if inv is None:
        raise LookupError(investigation_id)
    ticket = get_ticket_for_investigation(session, investigation_id)
    event = inv.event
    return {
        "investigation_id": inv.investigation_id,
        "thread_id": inv.thread_id,
        # Phase 8: where this investigation's trace is (trace_url is None with tracing off).
        "trace_id": trace_id_for(inv.investigation_id),
        "trace_url": trace_url(inv.investigation_id),
        "status": inv.status,
        "recurrence_count": inv.recurrence_count,
        "severity": inv.severity,
        "suspected_cause": inv.suspected_cause,
        "evidence": inv.evidence_json,
        "sop_references": inv.sop_references_json,
        "proposed_action": inv.proposed_action,
        "analysis_provider": inv.analysis_provider,
        "ticket_draft": inv.ticket_draft_json,
        "findings": inv.findings_json or [],
        "revision_count": inv.revision_count or 0,
        # Phase 10 time travel.
        "fork_of": inv.parent_investigation_id,
        "forked_from_checkpoint": inv.forked_from_checkpoint,
        "fork_edits": inv.fork_edits_json,
        "forks": [
            {"investigation_id": f.investigation_id, "status": f.status, "severity": f.severity,
             "checkpoint_id": f.forked_from_checkpoint, "edits": f.fork_edits_json,
             "created_at": f.created_at.isoformat() if f.created_at else None}
            for f in list_forks(session, inv.investigation_id)
        ],
        "reviewer": inv.reviewer,
        "review_comment": inv.review_comment,
        # Phase 11: the event's image and what the vision model said (None without one).
        "image": image_summary(img, inv.investigation_id) if (img := get_image_for_event(session, inv.event_id)) else None,
        "created_at": inv.created_at.isoformat() if inv.created_at else None,
        "updated_at": inv.updated_at.isoformat() if inv.updated_at else None,
        "event": {
            "event_id": event.event_id,
            "timestamp": event.timestamp.isoformat(),
            "plant_id": event.plant_id,
            "production_line": event.production_line,
            "booth_id": event.booth_id,
            "body_id": event.body_id,
            "defect_type": event.defect_type,
            "model_confidence": event.model_confidence,
            "telemetry": event.telemetry_json,
            "source": event.source,
        }
        if event
        else None,
        "ticket": {
            "ticket_id": ticket.ticket_id,
            "title": ticket.title,
            "status": ticket.status,
            "priority": ticket.priority,
            "approved_by": ticket.approved_by,
            "approved_at": ticket.approved_at.isoformat() if ticket.approved_at else None,
        }
        if ticket
        else None,
    }


def investigation_summaries(
    session: Session, status: str | None = None, limit: int = 50
) -> list[dict[str, Any]]:
    rows = list_investigations(session, status=status, limit=limit)
    out: list[dict[str, Any]] = []
    for inv in rows:
        event = inv.event
        out.append(
            {
                "investigation_id": inv.investigation_id,
                "event_id": inv.event_id,
                "status": inv.status,
                "severity": inv.severity,
                "recurrence_count": inv.recurrence_count,
                "booth_id": event.booth_id if event else None,
                "defect_type": event.defect_type if event else None,
                "created_at": inv.created_at.isoformat() if inv.created_at else None,
            }
        )
    return out
