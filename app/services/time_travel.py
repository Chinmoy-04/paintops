"""Time travel (Phase 10): fork an investigation from one of its checkpoints, with edits.

A fork is a new investigation (its own row and its own thread) that shares the original's
event. Its thread starts with a copy of the checkpoint's state plus the edits, written
with `update_state(..., as_node=<the node that led to that checkpoint>)`, so the graph
continues exactly where the original was at that point: the same next nodes run, now on
the edited state. The original thread is not touched.

A fork is a what-if run: it writes no long-term memory, and no reviewer decision is
accepted on it, so it can never create a ticket.

Phase 12: a fork may also run on another model (the A/B view: the same event and the
same checkpoint, base model vs fine-tuned).
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.database.repository import add_audit_event, create_investigation, get_investigation, update_investigation
from app.graph.builder import get_compiled_graph
from app.memory.cases import latest_findings
from app.schemas.event import InspectionEventCreate
from app.services.run_manager import RunManager

# State keys a fork may change. Event fields are merged into the event (telemetry too).
EDITABLE = {"event", "recurrence_count", "specialists_planned"}


def apply_edits(values: dict[str, Any], edits: dict[str, Any]) -> dict[str, Any]:
    """The checkpoint's values with the edits applied and validated. Raises ValueError."""
    unknown = set(edits) - EDITABLE
    if unknown:
        raise ValueError(f"These state keys cannot be edited: {', '.join(sorted(unknown))}")
    out = dict(values)
    if "event" in edits:
        event = {**(values.get("event") or {}), **(edits["event"] or {})}
        if "telemetry" in (edits["event"] or {}):
            event["telemetry"] = {**((values.get("event") or {}).get("telemetry") or {}), **(edits["event"]["telemetry"] or {})}
        if event.get("event_id") != (values.get("event") or {}).get("event_id"):
            raise ValueError("event_id cannot be edited")
        # Phase 11: the image stays the original's (the fork keeps its image_id).
        if {"image", "image_id"} & set(edits["event"] or {}):
            raise ValueError("the image cannot be edited; a fork keeps the original's image")
        out["event"] = InspectionEventCreate.model_validate(event).model_dump(mode="json", exclude={"image"})
    if "recurrence_count" in edits:
        count = edits["recurrence_count"]
        if not isinstance(count, int) or count < 0:
            raise ValueError("recurrence_count must be a whole number >= 0")
        out["recurrence_count"] = count
    if "specialists_planned" in edits:
        from app.graph.specialists import SPECS

        names = edits["specialists_planned"]
        if not isinstance(names, list) or not names or any(n not in SPECS for n in names):
            raise ValueError(f"specialists_planned must be a non-empty list of: {', '.join(SPECS)}")
        out["specialists_planned"] = list(dict.fromkeys(names))
    return out


async def fork_investigation(
    session: Session,
    investigation_id: str,
    checkpoint_id: str,
    edits: dict[str, Any],
    manager: RunManager,
    model: str | None = None,
) -> dict[str, Any]:
    """Create the fork and start its run. LookupError: unknown investigation or checkpoint;
    ValueError: the checkpoint cannot be forked or the edits are invalid."""
    inv = get_investigation(session, investigation_id)
    if inv is None:
        raise LookupError(f"Investigation not found: {investigation_id}")
    if manager.is_active(investigation_id):
        raise ValueError("The investigation is still running; fork it when it has stopped.")

    graph = get_compiled_graph()
    snap = await graph.aget_state({"configurable": {"thread_id": inv.thread_id, "checkpoint_id": checkpoint_id}})
    if not snap.values or snap.config["configurable"].get("checkpoint_id") != checkpoint_id:
        raise LookupError(f"Checkpoint not found: {checkpoint_id}")
    if not snap.next:
        raise ValueError("Nothing runs after this checkpoint (the run ended there); pick an earlier one.")
    if snap.parent_config is None:
        raise ValueError("This is the run's input checkpoint; pick a later one.")
    parent = await graph.aget_state(snap.parent_config)
    if not parent.next:
        raise ValueError("Cannot tell which node led to this checkpoint.")
    # In this graph every node of a parallel step leads to the same next node (fan in), so
    # the first one is a correct `as_node`.
    as_node = parent.next[0]

    values = apply_edits(dict(snap.values), edits)
    fork = create_investigation(
        session,
        event_id=inv.event_id,
        parent_investigation_id=inv.investigation_id,
        forked_from_checkpoint=checkpoint_id,
        fork_edits=edits,
    )
    values.update(investigation_id=fork.investigation_id, thread_id=fork.thread_id, fork_of=inv.investigation_id)
    if model:
        values["llm_model"] = model
    findings = latest_findings(values.get("findings") or [])
    analysis = values.get("analysis") or {}
    update_investigation(
        session,
        fork,
        recurrence_count=values.get("recurrence_count") or 1,
        severity=values.get("severity"),
        suspected_cause=analysis.get("suspected_cause"),
        evidence_json=analysis.get("evidence"),
        sop_references_json=analysis.get("sop_references"),
        findings_json=findings or None,
        ticket_draft_json=values.get("ticket_draft"),
        # Forked at the review (or the labelling queue), the fork pauses there at once: no
        # node sets the status.
        status={("human_review",): "awaiting_approval", ("label_image",): "awaiting_label"}.get(
            tuple(snap.next), "processing"
        ),
        revision_count=values.get("revision_count") or 0,
    )
    details = {"checkpoint_id": checkpoint_id, "as_node": as_node, "next": list(snap.next), "edits": edits, "model": model}
    add_audit_event(session, investigation_id=fork.investigation_id, node_name="api", action="fork_created", details={**details, "fork_of": inv.investigation_id})
    add_audit_event(session, investigation_id=inv.investigation_id, node_name="api", action="forked", details={**details, "fork": fork.investigation_id})
    session.commit()

    await graph.aupdate_state({"configurable": {"thread_id": fork.thread_id}}, values, as_node=as_node)
    # Input None: continue the fork's thread from the checkpoint just written.
    manager.start(fork.investigation_id, fork.thread_id, None)  # type: ignore[arg-type]
    return {"investigation_id": fork.investigation_id, "fork_of": inv.investigation_id, **details}
