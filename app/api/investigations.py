"""Investigation list/detail, live stream, stored steps, and checkpoint history."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterable
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.sse import EventSourceResponse, ServerSentEvent
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.models import check_model
from app.database.repository import get_investigation, list_investigation_steps
from app.database.session import get_session, get_session_factory
from app.graph.builder import get_compiled_graph
from app.services.investigation_service import investigation_detail, investigation_summaries
from app.services.run_manager import END_KINDS, get_run_manager, step_to_dict, to_jsonable
from app.services.time_travel import fork_investigation

router = APIRouter(prefix="/api", tags=["investigations"])


@router.get("/investigations")
def list_investigations_endpoint(
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=2000, description="Newest first (Phase 12: the dataset builder reads them all)"),
    session: Session = Depends(get_session),
) -> list[dict[str, Any]]:
    return investigation_summaries(session, status=status, limit=limit)


@router.get("/investigations/{investigation_id}")
def get_investigation_endpoint(
    investigation_id: str,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    try:
        return investigation_detail(session, investigation_id)
    except LookupError:
        raise HTTPException(status_code=404, detail="Investigation not found") from None


def _lookup(investigation_id: str) -> tuple[str, str] | None:
    """(status, thread_id) of the investigation, or None if it does not exist."""
    session = get_session_factory()()
    try:
        inv = get_investigation(session, investigation_id)
        return (inv.status, inv.thread_id) if inv else None
    finally:
        session.close()


def require_investigation(investigation_id: str) -> tuple[str, str]:
    """Dependency: 404 before a stream starts (an error inside a stream is too late)."""
    found = _lookup(investigation_id)
    if found is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return found


def _steps_after(investigation_id: str, after_seq: int) -> list[dict[str, Any]] | None:
    """Stored steps with seq > after_seq, or None if the investigation does not exist."""
    session = get_session_factory()()
    try:
        if get_investigation(session, investigation_id) is None:
            return None
        return [step_to_dict(s) for s in list_investigation_steps(session, investigation_id) if s.seq > after_seq]
    finally:
        session.close()


@router.get("/investigations/{investigation_id}/steps")
def get_steps(investigation_id: str, after_seq: int = Query(default=0, ge=0)) -> list[dict[str, Any]]:
    """Every stored step of the investigation (optionally only those after a seq)."""
    steps = _steps_after(investigation_id, after_seq)
    if steps is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return steps


def _sse(step: dict[str, Any]) -> ServerSentEvent:
    return ServerSentEvent(data=step, event=step["kind"], id=str(step["seq"]))


@router.get("/investigations/{investigation_id}/stream", response_class=EventSourceResponse)
async def stream_investigation(
    investigation_id: str,
    last_event_id: int | None = Header(default=None),
    after_seq: int = Query(default=0, ge=0),
    _: tuple[str, str] = Depends(require_investigation),
) -> AsyncIterable[ServerSentEvent]:
    """Server-Sent Events: replay the stored steps, then follow the live run.

    Each event's id is the step's seq. A reconnecting browser sends Last-Event-ID and
    gets only newer steps (`after_seq` does the same for curl). When no run is in
    progress the stream ends with an `end` event carrying the investigation status;
    after a reviewer decision, connect again to follow the resumed run.
    """
    manager = get_run_manager()
    # Subscribe BEFORE reading the stored steps, so a step stored in between is
    # still delivered (from the queue); seq removes the overlap.
    queue = manager.subscribe(investigation_id)
    try:
        last = last_event_id or after_seq
        for step in await asyncio.to_thread(_steps_after, investigation_id, last) or []:
            last = step["seq"]
            yield _sse(step)

        while manager.is_active(investigation_id) or not queue.empty():
            try:
                step = await asyncio.wait_for(queue.get(), timeout=1.0)
            except TimeoutError:
                continue
            if step["seq"] <= last:
                continue
            last = step["seq"]
            yield _sse(step)
            if step["kind"] in END_KINDS and not manager.is_active(investigation_id) and queue.empty():
                break

        # Phase 13: with worker pods a run can end between two reads of the follower;
        # whatever it stored and this stream has not sent yet is in the database.
        for step in await asyncio.to_thread(_steps_after, investigation_id, last) or []:
            last = step["seq"]
            yield _sse(step)

        found = await asyncio.to_thread(_lookup, investigation_id)
        yield ServerSentEvent(
            data={"investigation_id": investigation_id, "status": found[0] if found else None}, event="end"
        )
    finally:
        manager.unsubscribe(investigation_id, queue)


def _value_summary(values: dict[str, Any]) -> dict[str, Any]:
    """A few fields of a checkpoint's state: enough to pick one to fork from."""
    event = values.get("event") or {}
    return {
        "severity": values.get("severity"),
        "route": values.get("route"),
        "recurrence_count": values.get("recurrence_count"),
        "specialists_planned": values.get("specialists_planned"),
        "findings": len(values.get("findings") or []),
        "critique_round": values.get("critique_round"),
        "model_confidence": event.get("model_confidence"),
        "telemetry": event.get("telemetry"),
    }


@router.get("/investigations/{investigation_id}/history")
async def get_history(
    found: tuple[str, str] = Depends(require_investigation),
    summary: bool = Query(default=False, description="Only a few fields of each checkpoint's state (Phase 10)"),
) -> list[dict[str, Any]]:
    """The graph's checkpoints for this investigation, newest first (time-travel view)."""
    graph = get_compiled_graph()
    out: list[dict[str, Any]] = []
    async for snap in graph.aget_state_history({"configurable": {"thread_id": found[1]}}):
        metadata = snap.metadata or {}
        out.append(
            {
                "checkpoint_id": snap.config["configurable"]["checkpoint_id"],
                "parent_checkpoint_id": (snap.parent_config or {}).get("configurable", {}).get("checkpoint_id"),
                "step": metadata.get("step"),
                "source": metadata.get("source"),
                "next": list(snap.next),
                "created_at": snap.created_at,
                "interrupts": [to_jsonable(i) for t in snap.tasks for i in t.interrupts],
                **(
                    {"summary": _value_summary(snap.values)}
                    if summary
                    else {"values": to_jsonable(snap.values)}
                ),
            }
        )
    return out


@router.get("/investigations/{investigation_id}/agent")
async def get_agent_state(found: tuple[str, str] = Depends(require_investigation)) -> dict[str, Any]:
    """Phase 10: what the agents knew and decided: recalled memory, the plan, the critic's review."""
    snap = await get_compiled_graph().aget_state({"configurable": {"thread_id": found[1]}})
    values = snap.values or {}
    return to_jsonable(
        {
            "memories": values.get("memories"),
            "plan": values.get("plan"),
            "specialists_planned": values.get("specialists_planned"),
            "critique": values.get("critique"),
            "critique_round": values.get("critique_round"),
            "reviewed_findings": values.get("reviewed_findings"),
            "route": values.get("route"),
            "severity": values.get("severity"),
            "event": values.get("event"),
            "recurrence_count": values.get("recurrence_count"),
            "fork_of": values.get("fork_of"),
            "llm_model": values.get("llm_model"),
            "next": list(snap.next),
        }
    )


class ForkRequest(BaseModel):
    """Fork from a checkpoint of this investigation, with optional state edits."""

    checkpoint_id: str = Field(..., min_length=1)
    edits: dict[str, Any] = Field(default_factory=dict)
    # Phase 12: run the fork on this model (A/B view); None keeps the original's.
    model: str | None = Field(default=None, max_length=128)


@router.post("/investigations/{investigation_id}/fork", status_code=202)
async def post_fork(investigation_id: str, payload: ForkRequest, session: Session = Depends(get_session)) -> dict[str, Any]:
    """Phase 10 time travel: start a what-if run from a checkpoint (202; follow its stream)."""
    try:
        if payload.model:
            check_model(payload.model)
        return await fork_investigation(
            session, investigation_id, payload.checkpoint_id, payload.edits, get_run_manager(), payload.model
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
