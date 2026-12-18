"""The equipment specialist over A2A (Phase 7A): the remote agent investigates, PaintOps judges.

The event goes to the Microsoft Agent Framework service (`agents/equipment_maf/`) as an
A2A message. Its task comes back with the tool log: one JSON part per call and per
result (see `agents/equipment_maf/server.py` for the format). This module:

1. checks the task completed, and the log parses: each call pairs with its result by
   call_id and becomes a `ToolCallRecord`, and only the equipment tools are allowed;
2. runs the local `equipment.assess()` over the results, so hypothesis and confidence
   are PaintOps' own (the remote agent's text is never used);
3. re-emits `tool_call` / `tool_result` stream events from the log, so the live view
   shows the remote steps. They arrive together after the call returns, not live.

Anything wrong (timeout, connection error, failed task, a log that does not validate)
raises, and the node wrapper turns it into an honest `failed` finding.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any

import httpx
from a2a.client import ClientConfig, create_client
from a2a.helpers import get_text_parts
from a2a.types import Message, Part, Role, SendMessageRequest, Task, TaskState
from google.protobuf.struct_pb2 import Struct
from langgraph.config import get_stream_writer
from opentelemetry import propagate
from pydantic import ValidationError

from app.config import get_settings
from app.graph.specialists import equipment
from app.graph.specialists.base import STREAM_SUMMARY_CHARS, SpecialistInput, _brief
from app.schemas.event import event_timestamp
from app.schemas.finding import Finding, ToolCallRecord
from app.services.llm import provider_name

# Hard limit for the whole exchange: card, message, the remote agent's tool calls.
TIMEOUT_S = 30.0
ALLOWED_TOOLS = {"get_maintenance_history", "get_booth_defect_mix"}
LOG_MEDIA_TYPE = "application/json"


class RemoteAgentError(RuntimeError):
    """The remote agent did not deliver a usable result."""


def build_request(state: SpecialistInput) -> SendMessageRequest:
    event = state["event"]
    brief = _brief(event, int(state.get("recurrence_count") or 0)) + f"\nbooth_id: {event['booth_id']}"
    metadata = Struct()
    # agent-framework-a2a passes these to the tools (only `as_of` is accepted there).
    metadata.update({"agent_framework": {"function_invocation_kwargs": {"as_of": event_timestamp(event).isoformat()}}})
    message = Message(message_id=str(uuid.uuid4()), role=Role.ROLE_USER, parts=[Part(text=brief)])
    return SendMessageRequest(message=message, metadata=metadata)


def parse_tool_log(task: Task) -> list[ToolCallRecord]:
    """The task's tool log as validated records, in call order. Raises RemoteAgentError."""
    if task.status.state != TaskState.TASK_STATE_COMPLETED:
        why = " ".join(get_text_parts(task.status.message.parts)) if task.HasField("status") else ""
        raise RemoteAgentError(f"remote task ended {TaskState.Name(task.status.state)}: {why}".strip(": "))

    calls: dict[str, dict[str, Any]] = {}
    results: dict[str, dict[str, Any]] = {}
    for artifact in task.artifacts:
        for part in artifact.parts:
            if part.media_type != LOG_MEDIA_TYPE:
                continue  # the agent's closing words: not used
            try:
                item = json.loads(part.text)
            except ValueError as exc:
                raise RemoteAgentError(f"tool log part is not JSON: {part.text[:200]!r}") from exc
            if not isinstance(item, dict) or item.get("kind") not in ("tool_call", "tool_result"):
                raise RemoteAgentError(f"unexpected entry in the tool log: {json.dumps(item, default=str)[:200]}")
            call_id = item.get("call_id")
            if not isinstance(call_id, str) or not call_id:
                raise RemoteAgentError("tool log entry without a call_id")
            (calls if item["kind"] == "tool_call" else results)[call_id] = item

    records: list[ToolCallRecord] = []
    for call_id, call in calls.items():
        if call.get("name") not in ALLOWED_TOOLS:
            raise RemoteAgentError(f"remote agent called a tool PaintOps does not know: {call.get('name')!r}")
        if call_id not in results:
            continue  # asked for but never ran: assess() reports it as "Not checked"
        result = results[call_id]
        value = {"error": result["error"]} if result.get("error") else result.get("result")
        try:
            records.append(ToolCallRecord(name=call["name"], args=call.get("args") or {}, result=value))
        except ValidationError as exc:
            raise RemoteAgentError(f"tool log entry does not validate: {exc}") from exc
    return records


async def _send(state: SpecialistInput) -> Task:
    url = get_settings().equipment_a2a_url
    # Phase 8: the W3C `traceparent` header names the current span (this node's span in
    # Langfuse), so the remote agent's OpenTelemetry spans join the investigation's trace.
    headers: dict[str, str] = {}
    propagate.inject(headers)
    async with httpx.AsyncClient(timeout=TIMEOUT_S, headers=headers) as http:
        client = await create_client(url, ClientConfig(streaming=False, httpx_client=http))
        async for response in client.send_message(build_request(state)):
            if response.HasField("task"):
                return response.task
    raise RemoteAgentError("remote agent returned no task")


def _emit(records: list[ToolCallRecord]) -> None:
    writer = get_stream_writer()
    for record in records:
        writer({"type": "tool_call", "specialist": "equipment", "tool": record.name, "args": record.args, "via": "a2a"})
        writer(
            {
                "type": "tool_result",
                "specialist": "equipment",
                "tool": record.name,
                "ok": not (isinstance(record.result, dict) and "error" in record.result),
                # Per-tool timing stays on the remote side; the step says it came over A2A.
                "duration_ms": None,
                "via": "a2a",
                "summary": json.dumps(record.result, default=str)[:STREAM_SUMMARY_CHARS],
            }
        )


async def investigate_equipment(state: SpecialistInput) -> dict[str, Any]:
    """Run the equipment check on the remote agent; return PaintOps' Finding as a dict."""
    try:
        async with asyncio.timeout(TIMEOUT_S):
            task = await _send(state)
    except TimeoutError as exc:
        raise RemoteAgentError(f"no answer from the remote agent within {TIMEOUT_S:.0f} s") from exc
    records = parse_tool_log(task)
    _emit(records)

    latest = {record.name: record.result for record in records}
    assessment = equipment.assess(state["event"], latest)
    finding = Finding(
        specialist="equipment",
        hypothesis=assessment.hypothesis,
        confidence=round(max(0.0, min(1.0, assessment.confidence)), 2),
        evidence=assessment.evidence,
        tool_calls=records,
        provider=f"a2a:{provider_name()}",
    )
    return finding.model_dump(mode="json")
