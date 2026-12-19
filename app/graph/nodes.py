"""Node implementations for the PaintOps parent graph.

Each node reads the shared state, does one job, writes its audit row, and returns
only the keys it changed. Database writes happen inside nodes so the business
records always match what the graph has done.
"""

from __future__ import annotations

import asyncio
import base64
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

from langchain_core.runnables import RunnableConfig, RunnableLambda
from langgraph.errors import GraphBubbleUp
from langgraph.store.base import BaseStore
from langgraph.types import interrupt
from pydantic import ValidationError

from app.database.repository import (
    add_audit_event,
    enqueue_notification,
    get_event_image,
    get_investigation,
    set_event_label,
    update_investigation,
)
from app.database.session import get_session_factory
from app.graph import critic, supervisor
from app.graph.routing import MAX_REVISIONS, decide_route
from app.graph.specialists import specialist_graph
from app.graph.specialists.base import SpecialistInput
from app.graph.state import PaintOpsState
from app.rag.citations import check_citations
from app.schemas.analysis import AnalysisResult
from app.config import get_settings
from app.schemas.event import DEFECT_TYPES, NO_DEFECT, InspectionEventCreate, event_timestamp
from app.schemas.finding import Finding
from app.services.analysis_service import demo_cause_hypothesis, demo_severity
from app.memory.cases import latest_findings, recall, remember_outcome
from app.schemas.ticket import TicketDraft
from app.services.llm import provider_name
from app.services.ticket_service import build_ticket_draft, persist_approved_ticket
from app.services.vision import classify_image
from app.tools.quality_history import get_recent_booth_defects

logger = logging.getLogger(__name__)


def _session():
    return get_session_factory()()


def _record(
    investigation_id: str | None,
    node: str,
    action: str,
    details: dict[str, Any] | None = None,
    **investigation_fields: Any,
) -> None:
    """Write one audit row and, optionally, update investigation columns."""
    if not investigation_id:
        return
    session = _session()
    try:
        if investigation_fields:
            inv = get_investigation(session, investigation_id)
            if inv:
                update_investigation(session, inv, **investigation_fields)
        add_audit_event(
            session,
            investigation_id=investigation_id,
            node_name=node,
            action=action,
            details=details or {},
        )
        session.commit()
    finally:
        session.close()


# ---------------------------------------------------------------------------
# Intake and triage
# ---------------------------------------------------------------------------


def intake(state: PaintOpsState) -> dict[str, Any]:
    """Validate the event schema and defect type."""
    event = state.get("event") or {}
    errors: list[str] = []
    try:
        parsed = InspectionEventCreate.model_validate(event)
        # Phase 11: an image-only event has no defect_type yet (classify_defect sets it).
        if parsed.defect_type is not None and parsed.defect_type not in DEFECT_TYPES:
            errors.append(f"Unsupported defect_type: {parsed.defect_type}")
        normalised = parsed.model_dump(mode="json", exclude={"image"})
    except Exception as exc:  # noqa: BLE001
        errors.append(str(exc))
        normalised = event

    if not errors:
        _record(
            state.get("investigation_id"),
            "intake",
            "event_validated",
            {"event_id": normalised.get("event_id")},
        )

    result: dict[str, Any] = {"event": normalised}
    if errors:
        result["errors"] = list(state.get("errors") or []) + errors
    return result


# ---------------------------------------------------------------------------
# Phase 11: image classification and the human labelling queue
# ---------------------------------------------------------------------------


def classify_defect(state: PaintOpsState) -> dict[str, Any]:
    """Classify the event's image with the vision model (runs before the validation
    result is used). An event without an image passes through unchanged.

    The label is used only when the model is confident enough
    (VISION_CONFIDENCE_THRESHOLD); otherwise, or when the vision service fails, the image
    goes to the human labelling queue (`label_image`). A label sent with the event wins
    over the model's answer.
    """
    event = dict(state.get("event") or {})
    image_id = event.get("image_id")
    if state.get("errors") or not image_id:
        return {}
    investigation_id = state.get("investigation_id")
    threshold = get_settings().vision_confidence_threshold

    session = _session()
    try:
        row = get_event_image(session, image_id)
        if row is None:
            return {"errors": list(state.get("errors") or []) + [f"Image {image_id} not found"]}
        data = row.image_data
    finally:
        session.close()

    vision: dict[str, Any] = {"image_id": image_id, "threshold": threshold}
    try:
        result = classify_image(data)
    except Exception as exc:  # noqa: BLE001 - any failure means a person labels it
        logger.warning("vision service failed", extra={"investigation_id": investigation_id, "error": str(exc)})
        result, vision["error"] = None, f"Vision service failed: {exc}"

    if result is not None:
        vision.update(
            predicted=result["defect_type"],
            confidence=float(result["confidence"]),
            probabilities=result["probabilities"],
            model_version=result.get("model_version"),
        )
    if event.get("defect_type"):
        vision.update(status="classified", label=event["defect_type"], label_source="event")
    elif result is not None and vision["confidence"] >= threshold:
        vision.update(status="classified", label=vision["predicted"], label_source="model")
    else:
        vision["status"] = "needs_label"

    # A fork (what-if run) shares the original's image and event rows: it does not write them.
    if not state.get("fork_of"):
        _store_classification(event["event_id"], image_id, vision, result)

    details = {k: vision.get(k) for k in ("image_id", "predicted", "confidence", "status", "error")}
    if vision["status"] == "needs_label":
        _record(investigation_id, "classify_defect", "image_needs_label", details, status="awaiting_label")
    else:
        _record(investigation_id, "classify_defect", "image_classified", details)
    if vision.get("label_source") == "model" and vision["label"] != NO_DEFECT:
        event.update(defect_type=vision["label"], model_confidence=vision["confidence"])
    return {"event": event, "vision": vision}


def _store_classification(event_id: str, image_id: str, vision: dict[str, Any], result: dict[str, Any] | None) -> None:
    session = _session()
    try:
        row = get_event_image(session, image_id)
        if row is None:
            return
        row.status = vision["status"]
        row.error = vision.get("error")
        if result is not None:
            row.predicted_type = vision["predicted"]
            row.confidence = vision["confidence"]
            row.probabilities_json = vision["probabilities"]
            row.model_version = vision.get("model_version")
            row.heatmap_png = base64.b64decode(result["heatmap"])
        if vision.get("label_source") == "model":
            row.label = vision["label"]
            set_event_label(session, event_id, vision["label"], vision["confidence"])
        session.commit()
    finally:
        session.close()


def label_image(state: PaintOpsState) -> dict[str, Any]:
    """Pause until a person labels the image (the human labelling queue).

    Resume payload: {label, labeller}. Nothing is written before the interrupt, because
    the node runs again from the top on resume.
    """
    vision = dict(state.get("vision") or {})
    answer = interrupt(
        {
            "type": "label_required",
            "investigation_id": state.get("investigation_id"),
            "image_id": vision.get("image_id"),
            "predicted": vision.get("predicted"),
            "confidence": vision.get("confidence"),
            "probabilities": vision.get("probabilities"),
            "error": vision.get("error"),
            "allowed_labels": [NO_DEFECT, *DEFECT_TYPES],
            "message": "The vision model was not sure about this SYNTHETIC panel image. Choose its label.",
        }
    )
    if not isinstance(answer, dict) or answer.get("label") not in (NO_DEFECT, *DEFECT_TYPES):
        raise ValueError(f"Invalid label answer: {answer!r}")
    label, labeller = answer["label"], str(answer.get("labeller") or "unknown")
    event = dict(state.get("event") or {})

    if not state.get("fork_of"):  # a fork does not change the shared image and event rows
        session = _session()
        try:
            row = get_event_image(session, vision["image_id"])
            if row is not None:
                row.status, row.label, row.labelled_by = "labelled", label, labeller
                row.labelled_at = datetime.now(UTC).replace(tzinfo=None)
            # A person's label is certain, so it counts as confidence 1.0 downstream.
            set_event_label(session, event["event_id"], label, 1.0)
            session.commit()
        finally:
            session.close()
    _record(
        state.get("investigation_id"),
        "label_image",
        "image_labelled",
        {"image_id": vision.get("image_id"), "label": label, "labeller": labeller, "predicted": vision.get("predicted")},
        status="processing",
    )
    vision.update(status="labelled", label=label, label_source="human", labeller=labeller)
    if label != NO_DEFECT:
        event.update(defect_type=label, model_confidence=1.0)
    return {"event": event, "vision": vision}


def record_no_defect(state: PaintOpsState) -> dict[str, Any]:
    """Terminal node: the image shows no defect, so there is nothing to investigate."""
    vision = state.get("vision") or {}
    _record(
        state.get("investigation_id"),
        "record_no_defect",
        "no_defect_found",
        {"image_id": vision.get("image_id"), "label_source": vision.get("label_source")},
        status="no_defect",
    )
    return {}


def triage(state: PaintOpsState) -> dict[str, Any]:
    """Count recent same-booth, same-defect events (the recurrence signal)."""
    event = state.get("event") or {}
    try:
        as_of = event_timestamp(event)
    except ValueError:
        as_of = datetime.now(UTC).replace(tzinfo=None)

    session = _session()
    try:
        recent, count = get_recent_booth_defects(
            session,
            booth_id=str(event.get("booth_id")),
            defect_type=str(event.get("defect_type")),
            as_of=as_of,
        )
    finally:
        session.close()

    _record(
        state.get("investigation_id"),
        "triage",
        "history_queried",
        {"recurrence_count": count},
        recurrence_count=count,
    )
    return {"recent_events": recent, "recurrence_count": count}


def recall_memory(state: PaintOpsState, store: BaseStore) -> dict[str, Any]:
    """Phase 10: recall similar past cases and this booth's known issues (long-term memory)."""
    memories = recall(store, dict(state))
    _record(
        state.get("investigation_id"),
        "recall_memory",
        "memory_recalled",
        {
            "similar_cases": [(c["investigation_id"], c["score"]) for c in memories["similar_cases"]],
            "known_issues": [i.get("defect_type") for i in memories["known_issues"]],
        },
    )
    return {"memories": memories}


def plan_investigation(state: PaintOpsState) -> dict[str, Any]:
    """Supervisor: decide which specialists investigate this defect.

    The base plan is the fixed defect -> specialists map (app/graph/specialists). Phase 10:
    rules, and with a real model the model, may ADD specialists or ask for a second round
    (app/graph/supervisor.py); nothing is removed. The fan out happens on the outgoing
    edge (routing.dispatch_specialists).
    """
    defect = str((state.get("event") or {}).get("defect_type"))
    result = supervisor.plan(dict(state))
    _record(
        state.get("investigation_id"),
        "plan_investigation",
        "investigation_planned",
        {"defect_type": defect, "specialists": result["planned"], **result["plan"]},
    )
    return {"specialists_planned": result["planned"], "plan": result["plan"]}


# ---------------------------------------------------------------------------
# Specialists (run in parallel via Send)
# ---------------------------------------------------------------------------


def _finish_specialist(name: str, state: SpecialistInput, finding: dict[str, Any]) -> dict[str, Any]:
    """Audit-log a specialist's finding and hand it to the parent graph."""
    _record(
        state.get("investigation_id"),
        f"{name}_agent",
        "specialist_finished",
        {
            "status": finding["status"],
            "confidence": finding["confidence"],
            "tool_calls": [t["name"] for t in finding.get("tool_calls") or []],
            "error": finding.get("error"),
        },
    )
    return {"findings": [finding]}


def _failed(name: str, exc: Exception) -> dict[str, Any]:
    logger.exception("%s specialist failed", name)
    return Finding.failed(name, f"{type(exc).__name__}: {exc}", provider_name()).model_dump(mode="json")  # type: ignore[arg-type]


def make_specialist_node(name: str) -> Callable[[SpecialistInput, RunnableConfig], dict[str, Any]]:
    """Wrap a specialist subgraph so that its failure becomes a `failed` Finding.

    The subgraph is invoked inside this node rather than added as a node itself:
    that lets us catch an exception that survives the agent's RetryPolicy and turn
    it into an honest failed finding, so one broken specialist cannot sink the
    whole investigation. Passing `config` through keeps it a proper nested
    subgraph (it shares the parent's checkpointer and shows up when streaming).
    """

    def run_specialist(state: SpecialistInput, config: RunnableConfig) -> dict[str, Any]:
        try:
            out = specialist_graph(name).invoke(dict(state), config)
            finding = out["finding"]
        except GraphBubbleUp:
            raise  # interrupts and other control flow must reach the parent
        except Exception as exc:  # noqa: BLE001
            finding = _failed(name, exc)
        return _finish_specialist(name, state, finding)

    run_specialist.__name__ = f"{name}_agent"
    return run_specialist


def make_remote_specialist_node(
    name: str, investigate: Callable[[SpecialistInput], Awaitable[dict[str, Any]]]
) -> RunnableLambda:
    """A specialist that runs elsewhere (Phase 7A: over A2A), with the same failure handling.

    `investigate` is async. Under `astream` (the API) the node runs it on the event loop;
    under plain `invoke` (tests, the evaluation) the sync half runs it with asyncio.run,
    which is safe because LangGraph runs sync nodes outside any event loop.
    """

    async def arun(state: SpecialistInput, config: RunnableConfig) -> dict[str, Any]:
        try:
            finding = await investigate(state)
        except GraphBubbleUp:
            raise
        except Exception as exc:  # noqa: BLE001
            finding = _failed(name, exc)
        return _finish_specialist(name, state, finding)

    def run(state: SpecialistInput, config: RunnableConfig) -> dict[str, Any]:
        return asyncio.run(arun(state, config))

    return RunnableLambda(run, afunc=arun, name=f"{name}_agent")


def _text_of(finding: dict[str, Any]) -> str:
    return " ".join([finding.get("hypothesis") or "", *(finding.get("evidence") or [])])


def build_analysis(state: PaintOpsState, findings: list[dict[str, Any]]) -> AnalysisResult:
    """Merge findings (one per specialist) into one analysis with a deterministic severity."""
    event = state.get("event") or {}
    defect = str(event.get("defect_type"))
    confidence = float(event.get("model_confidence") or 0)
    recurrence = int(state.get("recurrence_count") or 0)
    findings = sorted(findings, key=lambda f: f["specialist"])
    ok = [f for f in findings if f["status"] == "ok"]
    failed = [f for f in findings if f["status"] == "failed"]

    # Severity: confidence + recurrence (same rules as before), nudged up from low
    # to medium when a specialist found a strong signal. Never above medium from
    # findings alone, so the LLM-facing part cannot push an event into a ticket.
    severity = demo_severity(defect, confidence, recurrence)
    strongest = max((f["confidence"] for f in ok), default=0.0)
    if severity == "low" and strongest >= 0.75:
        severity = "medium"

    signals = sorted((f for f in ok if f["confidence"] >= 0.5), key=lambda f: -f["confidence"])
    if signals:
        suspected = " ".join(f["hypothesis"] for f in signals[:2])
    else:
        suspected = demo_cause_hypothesis(defect) + " No specialist found a specific signal."

    # Citation check (Phase 9): keep only references that exist, contain their quoted
    # text and address this defect; one per document. Removals are flagged in the evidence.
    sop_refs, citation_flags = check_citations(
        [ref for f in findings for ref in f.get("sop_references") or []],
        defect,
        texts=[_text_of(f) for f in ok],
    )
    sop_search_ran = any(
        t.get("name") == "search_sops" for f in ok for t in f.get("tool_calls") or []
    )
    if not sop_search_ran:
        suspected += " SOP retrieval did not complete."
    elif not sop_refs:
        suspected += " No relevant synthetic SOP chunks were retrieved."

    evidence = [
        f"Defect type: {defect}",
        f"Model confidence: {confidence:.2f}",
        f"Booth: {event.get('booth_id')}",
        f"Recurrence count in window (incl. current): {recurrence}",
    ]
    evidence += [f"[{f['specialist']}] {line}" for f in ok for line in f.get("evidence") or []]
    evidence += [f"[{f['specialist']}] specialist failed: {f.get('error')}" for f in failed]
    evidence += [
        f"Citation check: {flag['doc_id']} {'removed' if flag['removed'] else 'flagged'}: {flag['reason']}"
        for flag in citation_flags
    ]

    uncertainty = "SYNTHETIC DEMO: causes are hypotheses only; not confirmed root causes."
    if failed:
        uncertainty += " Missing checks from failed specialists: " + ", ".join(f["specialist"] for f in failed) + "."

    analysis = AnalysisResult(
        suspected_cause=suspected,
        evidence=evidence,
        uncertainty=uncertainty,
        severity=severity,  # type: ignore[arg-type]
        sop_references=sop_refs,
        no_relevant_sop_found=not sop_refs,
        citation_flags=citation_flags,
        analysis_provider=",".join(sorted({f.get("provider") or "unknown" for f in findings})) or "none",
        rationale=(
            f"severity={severity} from model confidence {confidence}, recurrence {recurrence}, "
            f"strongest specialist confidence {strongest}"
        ),
    )
    return analysis


def synthesise(state: PaintOpsState) -> dict[str, Any]:
    """Merge the latest finding of each specialist into one analysis.

    A critic send-back (Phase 10) appends newer findings; only the latest per specialist
    counts.
    """
    findings = latest_findings(state.get("findings") or [])
    analysis = build_analysis(state, findings)
    _record(
        state.get("investigation_id"),
        "synthesise",
        "analysis_completed",
        {
            "severity": analysis.severity,
            "analysis_provider": analysis.analysis_provider,
            "findings_ok": sum(f["status"] == "ok" for f in findings),
            "findings_failed": sum(f["status"] == "failed" for f in findings),
        },
        severity=analysis.severity,
        suspected_cause=analysis.suspected_cause,
        evidence_json=analysis.evidence,
        sop_references_json=analysis.sop_references,
        analysis_provider=analysis.analysis_provider,
        findings_json=findings,
    )
    return {"analysis": analysis.model_dump(), "severity": analysis.severity, "sop_results": analysis.sop_references}


def critique(state: PaintOpsState) -> dict[str, Any]:
    """Phase 10 critic: challenge the analysis; lower confidence or send back once (app/graph/critic.py)."""
    verdict = critic.review(dict(state))
    reviewed = verdict.pop("reviewed_findings")
    previous = state.get("critique") or {}
    ceiling = previous.get("severity_before") or state.get("severity")
    analysis = build_analysis(state, reviewed)
    severity = critic.cap_severity(analysis.severity, ceiling)
    lines = [f"Critic ({i['kind'].replace('_', ' ')}, {i['specialist']}): {i['detail']}" for i in verdict["issues"]]
    if verdict["send_back"]:
        lines.append("Critic: sent back for one more round: " + ", ".join(sorted(verdict["send_back"])))
    elif previous.get("send_back"):
        # Second pass: synthesise rebuilt the analysis, so say again what the first pass did.
        lines.insert(0, "Critic: sent back for one more round (done): " + ", ".join(sorted(previous["send_back"])))
    uncertainty = analysis.uncertainty
    if any(i["kind"] == "missing_check" for i in verdict["issues"]) and not verdict["send_back"]:
        uncertainty += " The critic found checks still missing."
    analysis = analysis.model_copy(
        update={
            "severity": severity,
            "evidence": [*analysis.evidence, *lines],
            "uncertainty": uncertainty,
            "rationale": analysis.rationale + (f"; capped at {ceiling} by the critic" if severity != analysis.severity else ""),
        }
    )
    verdict["severity_before"] = ceiling
    verdict["severity_after"] = severity
    _record(
        state.get("investigation_id"),
        "critique",
        "analysis_critiqued",
        {k: v for k, v in verdict.items()},
        severity=severity,
        suspected_cause=analysis.suspected_cause,
        evidence_json=analysis.evidence,
        sop_references_json=analysis.sop_references,
        findings_json=reviewed,
    )
    return {
        "critique": verdict,
        "critique_round": verdict["pass"],
        "reviewed_findings": reviewed,
        "analysis": analysis.model_dump(),
        "severity": severity,
        "sop_results": analysis.sop_references,
    }


# ---------------------------------------------------------------------------
# Routing, drafting, human review
# ---------------------------------------------------------------------------


def route_decision(state: PaintOpsState) -> dict[str, Any]:
    """Apply the deterministic Python routing policy."""
    route = decide_route(
        recurrence_count=int(state.get("recurrence_count") or 0),
        severity=str(state.get("severity") or "low"),
    )
    _record(state.get("investigation_id"), "route_decision", "route_selected", {"route": route})
    return {"route": route}


def draft_ticket(state: PaintOpsState) -> dict[str, Any]:
    """Draft the action ticket; on a revision loop, include the reviewer's notes."""
    draft = build_ticket_draft(
        event=state.get("event") or {},
        analysis=state.get("analysis") or {},
        sop_results=state.get("sop_results") or [],
    )
    notes = list(state.get("revision_notes") or [])
    if notes:
        lines = "\n".join(f"- Revision {i}: {note}" for i, note in enumerate(notes, start=1))
        draft = draft.model_copy(
            update={
                "title": f"{draft.title} (rev {len(notes)})",
                "description": (
                    f"{draft.description}\n\nReviewer revision requests "
                    f"(recorded; demo drafts do not rewrite the content):\n{lines}"
                ),
            }
        )
    payload = draft.model_dump()
    _record(
        state.get("investigation_id"),
        "draft_ticket",
        "ticket_drafted",
        {"title": draft.title, "revision": len(notes)},
        status="awaiting_approval",
        proposed_action=draft.title,
        ticket_draft_json=payload,
        revision_count=len(notes),
    )
    _queue_approval_needed(state, draft.title)
    return {"ticket_draft": payload}


def _queue_approval_needed(state: PaintOpsState, title: str) -> None:
    """Tell reviewers a draft is waiting. Once per investigation: a revision, asked for
    by the reviewer, does not queue another (the outbox keeps one row per kind)."""
    investigation_id = state.get("investigation_id")
    if not investigation_id:
        return
    event = state.get("event") or {}
    session = _session()
    try:
        row = enqueue_notification(
            session,
            investigation_id=str(investigation_id),
            kind="approval_needed",
            payload={
                "event_id": event.get("event_id"),
                "booth_id": event.get("booth_id"),
                "defect_type": event.get("defect_type"),
                "severity": state.get("severity"),
                "ticket_title": title,
            },
        )
        add_audit_event(
            session,
            investigation_id=str(investigation_id),
            node_name="draft_ticket",
            action="notification_queued",
            details={"kind": "approval_needed", "notification_id": row.notification_id},
        )
        session.commit()
    finally:
        session.close()


def human_review(state: PaintOpsState) -> dict[str, Any]:
    """
    Pause for a human decision via LangGraph interrupt().

    On resume the node runs again from the top and interrupt() returns the
    reviewer's answer, so nothing irreversible may happen before the interrupt.
    """
    count = int(state.get("revision_count") or 0)
    can_revise = count < MAX_REVISIONS
    allowed = ["approved", "rejected"] + (["revise"] if can_revise else [])
    decision = interrupt(
        {
            "type": "approval_required",
            "investigation_id": state.get("investigation_id"),
            "ticket_draft": state.get("ticket_draft"),
            "evidence_summary": (state.get("analysis") or {}).get("evidence"),
            "sop_references": (state.get("analysis") or {}).get("sop_references"),
            "allowed_decisions": allowed,
            "revision_count": count,
            "message": (
                "Approve, reject, or request a revision of this SYNTHETIC action ticket. "
                "Not for real production decisions."
            ),
        }
    )
    # Expected resume payload: {decision, reviewer, comment?}
    if not isinstance(decision, dict):
        decision = {"decision": "rejected", "reviewer": "unknown", "comment": str(decision)}

    reviewer = decision.get("reviewer", "unknown")
    comment = decision.get("comment") or ""
    status = decision.get("decision", "rejected")
    base: dict[str, Any] = {"approval_decision": decision, "reviewer": reviewer, "review_comment": comment}

    # Phase 10: the reviewer may edit the draft and approve it as edited.
    edits = decision.get("ticket_draft") or {}
    if status == "approved" and edits:
        current = state.get("ticket_draft") or {}
        try:
            edited = TicketDraft.model_validate({**current, **edits}).model_dump()
        except ValidationError as exc:
            edited = None
            _record(state.get("investigation_id"), "human_review", "draft_edit_invalid", {"error": str(exc)[:500]})
        if edited is not None:
            changed = sorted(k for k in edited if edited[k] != current.get(k))
            _record(
                state.get("investigation_id"),
                "human_review",
                "draft_edited",
                {"reviewer": reviewer, "fields": changed},
                ticket_draft_json=edited,
                proposed_action=edited["title"],
            )
            base["ticket_draft"] = edited

    if status == "revise":
        if not can_revise:
            _record(
                state.get("investigation_id"),
                "human_review",
                "revision_refused",
                {"reviewer": reviewer, "revision_count": count, "max_revisions": MAX_REVISIONS},
            )
            return {**base, "approval_status": "revise_refused"}
        notes = list(state.get("revision_notes") or []) + [comment or "(no comment given)"]
        _record(
            state.get("investigation_id"),
            "human_review",
            "revision_requested",
            {"reviewer": reviewer, "comment": comment, "revision": len(notes)},
        )
        return {**base, "approval_status": "revise", "revision_notes": notes, "revision_count": len(notes)}

    if status not in {"approved", "rejected"}:
        status = "rejected"
    return {**base, "approval_status": status}


# ---------------------------------------------------------------------------
# Outcomes
# ---------------------------------------------------------------------------


def create_ticket(state: PaintOpsState) -> dict[str, Any]:
    """Insert exactly one action ticket after approval."""
    investigation_id = str(state.get("investigation_id"))
    event = state.get("event") or {}
    reviewer = state.get("reviewer") or "unknown"
    session = _session()
    try:
        ticket_id = persist_approved_ticket(
            session,
            investigation_id=investigation_id,
            event_id=str(event.get("event_id")),
            draft=state.get("ticket_draft") or {},
            approved_by=reviewer,
        )
        inv = get_investigation(session, investigation_id)
        if inv:
            update_investigation(
                session,
                inv,
                status="approved",
                reviewer=reviewer,
                review_comment=state.get("review_comment") or None,
            )
        add_audit_event(
            session,
            investigation_id=investigation_id,
            node_name="create_ticket",
            action="ticket_created",
            details={"ticket_id": ticket_id, "approved_by": reviewer},
        )
        session.commit()
    finally:
        session.close()
    return {"ticket_id": ticket_id}


def record_rejection(state: PaintOpsState) -> dict[str, Any]:
    """Record rejection without creating a ticket."""
    _record(
        state.get("investigation_id"),
        "record_rejection",
        "approval_rejected",
        {"reviewer": state.get("reviewer"), "comment": state.get("review_comment")},
        status="rejected",
        reviewer=state.get("reviewer"),
        review_comment=state.get("review_comment") or None,
    )
    return {}


def _remember(state: PaintOpsState, store: BaseStore | None, node: str) -> None:
    """Phase 10: write the outcome to long-term memory (forks do not write)."""
    case = remember_outcome(store, dict(state))
    if case is not None:
        _record(state.get("investigation_id"), node, "memory_written", {"outcome": case["outcome"], "booth_id": case["booth_id"]})


def notify(state: PaintOpsState, store: BaseStore) -> dict[str, Any]:
    """Queue a notification about the outcome. Delivery is n8n's job (Phase 6)."""
    investigation_id = str(state.get("investigation_id"))
    event = state.get("event") or {}
    kind = "ticket_created" if state.get("ticket_id") else "approval_rejected"
    payload = {
        "event_id": event.get("event_id"),
        "booth_id": event.get("booth_id"),
        "defect_type": event.get("defect_type"),
        "severity": state.get("severity"),
        "ticket_id": state.get("ticket_id"),
        "reviewer": state.get("reviewer"),
    }
    session = _session()
    try:
        row = enqueue_notification(session, investigation_id=investigation_id, kind=kind, payload=payload)
        add_audit_event(
            session,
            investigation_id=investigation_id,
            node_name="notify",
            action="notification_queued",
            details={"kind": kind, "notification_id": row.notification_id},
        )
        session.commit()
    finally:
        session.close()
    _remember(state, store, "notify")
    return {"notification": {"kind": kind, **payload}}


def record_observation(state: PaintOpsState, store: BaseStore) -> dict[str, Any]:
    """Mark investigation as monitored (no ticket); remember the outcome."""
    _record(
        state.get("investigation_id"),
        "record_observation",
        "observation_recorded",
        {"route": "monitor"},
        status="monitored",
    )
    _remember(state, store, "record_observation")
    return {}


def record_invalid(state: PaintOpsState) -> dict[str, Any]:
    """Terminal node for events that failed validation: mark invalid, no analysis."""
    _record(
        state.get("investigation_id"),
        "record_invalid",
        "event_rejected_invalid",
        {"errors": list(state.get("errors") or [])},
        status="invalid",
    )
    return {}
