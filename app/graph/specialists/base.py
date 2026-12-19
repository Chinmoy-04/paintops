"""Shared builder for specialist agent subgraphs.

Every specialist is its own compiled StateGraph with private state:

    START -> agent -> (tool calls?) -> tools -> agent -> ... -> report -> END

- `agent` asks the chat model what to do next. It has a RetryPolicy, so a flaky
  model call is retried before the specialist gives up.
- `tools` runs the tool calls the model asked for and feeds the results back.
- `report` turns what the tools returned into one Finding. In DEMO_MODE the
  specialist's deterministic `assess` writes it; with a real model the model writes
  hypothesis, confidence and evidence as JSON, validated against FindingDraft, with
  one repair attempt (see `draft_finding`).
- The loop is capped at MAX_TOOL_ROUNDS model turns.

The parent graph never sees `messages` or `tool_log`; it only receives the Finding.
"""

from __future__ import annotations

import json
import operator
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Any, Literal, TypedDict

from langchain_core.messages import AIMessage, AnyMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_core.tools import BaseTool
from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.types import RetryPolicy, default_retry_on
from pydantic import ValidationError

from app.config import get_settings
from app.schemas.finding import Finding, FindingDraft, SpecialistName, ToolCallRecord
from app.services.llm import get_chat_model, provider_name

MAX_TOOL_ROUNDS = 4
# Tool results in live stream events are cut to this many characters (the full result
# is in the Finding).
STREAM_SUMMARY_CHARS = 300


def _retry_model_errors(exc: Exception) -> bool:
    # LangGraph's default skips every OSError, which includes the built-in
    # TimeoutError. A timed-out model call is worth retrying, so add it back.
    return isinstance(exc, TimeoutError) or default_retry_on(exc)


AGENT_RETRY = RetryPolicy(
    max_attempts=3,
    initial_interval=0.1,
    max_interval=1.0,
    jitter=False,
    retry_on=_retry_model_errors,
)


class SpecialistInput(TypedDict, total=False):
    """What the parent sends to a specialist (via Send)."""

    event: dict[str, Any]
    investigation_id: str
    recurrence_count: int
    # Phase 10: lines from long-term memory (similar past cases, the booth's known issues),
    # and, on a send-back round, what the critic asked this specialist to do.
    memory_lines: list[str]
    critic_notes: list[str]


class SpecialistState(SpecialistInput, total=False):
    """Private working state of one specialist run."""

    messages: Annotated[list[AnyMessage], add_messages]
    tool_log: Annotated[list[dict[str, Any]], operator.add]
    rounds: int
    finding: dict[str, Any]


@dataclass(frozen=True)
class Assessment:
    """A specialist's judgement of its tool results, before it becomes a Finding."""

    hypothesis: str
    confidence: float
    evidence: list[str]
    sop_references: list[dict[str, Any]] | None = None


@dataclass(frozen=True)
class SpecialistSpec:
    name: SpecialistName
    system_prompt: str
    # Tools bound to this event (booth and time are fixed; the model picks the rest).
    make_tools: Callable[[dict[str, Any]], list[BaseTool]]
    # DEMO_MODE only: the tool calls the scripted model will make for this event.
    demo_script: Callable[[dict[str, Any]], list[dict[str, Any]]]
    # Turns the tool results into a hypothesis. Deterministic rules over real data.
    assess: Callable[[dict[str, Any], dict[str, Any]], Assessment]


def not_run(results: dict[str, Any], *tool_names: str) -> list[str]:
    """Tools the agent never called. "Not checked" must never read as "nothing found"."""
    return [name for name in tool_names if name not in results]


FINDING_REQUEST = (
    "Now write your finding as ONLY a JSON object, with no other text, and these keys:\n"
    '  "hypothesis": one or two sentences naming a possible cause (never a confirmed root cause);\n'
    '  "confidence": a number from 0 to 1 for how well the tool results support it;\n'
    '  "evidence": 1 to 8 short strings, each stating a fact from the tool results above.\n'
    "Do not treat a tool you did not call as having found nothing."
)


class FindingDraftError(ValueError):
    """The model's finding was still invalid after the one repair attempt."""


def _json_object(text: str) -> str:
    """The outermost {...} in a reply; small models like to wrap JSON in prose or fences."""
    start, end = text.find("{"), text.rfind("}")
    return text[start : end + 1] if 0 <= start < end else text


def draft_finding(messages: list[AnyMessage]) -> FindingDraft:
    """Ask the model for its finding as JSON and validate it. One repair, then give up."""
    # A tool request left unanswered (the round cap was hit) would make the API refuse
    # the conversation, so it is dropped.
    if messages and isinstance(messages[-1], AIMessage) and messages[-1].tool_calls:
        messages = messages[:-1]
    conversation = [*messages, HumanMessage(content=FINDING_REQUEST)]
    model = get_chat_model()
    for attempt in (1, 2):
        reply = model.invoke(conversation)
        text = reply.content if isinstance(reply.content, str) else json.dumps(reply.content)
        try:
            return FindingDraft.model_validate_json(_json_object(text))
        except ValidationError as exc:
            if attempt == 2:
                raise FindingDraftError(f"finding still invalid after one repair: {exc}") from exc
            # The repair: show the model its reply and exactly what was wrong with it.
            conversation += [
                AIMessage(content=text),
                HumanMessage(content=f"That reply was not valid:\n{exc}\nReply with the corrected JSON object only."),
            ]
    raise AssertionError("unreachable")


def _brief(
    event: dict[str, Any], recurrence_count: int, memory_lines: list[str] | None = None, critic_notes: list[str] | None = None
) -> str:
    text = (
        "Investigate this SYNTHETIC paint inspection event. Use your tools, then stop.\n"
        f"Event: {json.dumps(event, default=str)}\n"
        f"Same-booth, same-defect events in the recurrence window: {recurrence_count}"
    )
    if memory_lines:
        text += "\nFrom past investigations (context, not proof; check with your tools):\n" + "\n".join(
            f"- {line}" for line in memory_lines
        )
    if critic_notes:
        text += "\nA reviewer of your earlier answer asked you to:\n" + "\n".join(f"- {note}" for note in critic_notes)
    return text


def build_specialist_graph(spec: SpecialistSpec):
    """Compile the agent -> tools -> report loop for one specialist."""

    def agent(state: SpecialistState) -> dict[str, Any]:
        event = state["event"]
        history = list(state.get("messages") or [])
        new: list[AnyMessage] = []
        if not history:
            new = [
                SystemMessage(content=spec.system_prompt),
                HumanMessage(
                    content=_brief(
                        event,
                        int(state.get("recurrence_count") or 0),
                        state.get("memory_lines"),
                        state.get("critic_notes"),
                    )
                ),
            ]
        model = get_chat_model(demo_script=spec.demo_script(event)).bind_tools(spec.make_tools(event))
        response = model.invoke(history + new)
        return {"messages": [*new, response], "rounds": int(state.get("rounds") or 0) + 1}

    def tools(state: SpecialistState) -> dict[str, Any]:
        by_name = {t.name: t for t in spec.make_tools(state["event"])}
        last = state["messages"][-1]
        # Custom stream events (stream_mode="custom"): the live view shows each tool
        # call as it happens. Outside a streaming run the writer does nothing.
        writer = get_stream_writer()
        replies: list[ToolMessage] = []
        log: list[dict[str, Any]] = []
        for call in last.tool_calls:
            writer({"type": "tool_call", "specialist": spec.name, "tool": call["name"], "args": call["args"]})
            started = time.perf_counter()
            tool = by_name.get(call["name"])
            if tool is None:
                result: Any = {"error": f"Unknown tool {call['name']}"}
            else:
                result = tool.invoke(call["args"])
            writer(
                {
                    "type": "tool_result",
                    "specialist": spec.name,
                    "tool": call["name"],
                    "ok": not (isinstance(result, dict) and "error" in result),
                    "duration_ms": round((time.perf_counter() - started) * 1000),
                    "summary": json.dumps(result, default=str)[:STREAM_SUMMARY_CHARS],
                }
            )
            log.append({"name": call["name"], "args": call["args"], "result": result})
            replies.append(
                ToolMessage(content=json.dumps(result, default=str), tool_call_id=call["id"], name=call["name"])
            )
        return {"messages": replies, "tool_log": log}

    def after_agent(state: SpecialistState) -> Literal["tools", "report"]:
        last = state["messages"][-1]
        if getattr(last, "tool_calls", None) and int(state.get("rounds") or 0) < MAX_TOOL_ROUNDS:
            return "tools"
        return "report"

    def report(state: SpecialistState) -> dict[str, Any]:
        log = state.get("tool_log") or []
        latest: dict[str, Any] = {}
        for entry in log:
            latest[entry["name"]] = entry["result"]
        assessment = spec.assess(state["event"], latest)
        hypothesis, confidence, evidence = assessment.hypothesis, assessment.confidence, assessment.evidence
        if not get_settings().demo_mode:
            draft = draft_finding(list(state.get("messages") or []))
            # "Not checked" lines come from code, so a skipped tool never reads as "nothing found".
            not_checked = [e for e in assessment.evidence if e.startswith("Not checked:")]
            hypothesis, confidence, evidence = draft.hypothesis, draft.confidence, [*not_checked, *draft.evidence]
        finding = Finding(
            specialist=spec.name,
            hypothesis=hypothesis,
            confidence=round(max(0.0, min(1.0, confidence)), 2),
            evidence=evidence,
            sop_references=assessment.sop_references or [],
            tool_calls=[ToolCallRecord(**entry) for entry in log],
            provider=provider_name(),
        )
        return {"finding": finding.model_dump(mode="json")}

    graph = StateGraph(SpecialistState, input_schema=SpecialistInput)
    graph.add_node("agent", agent, retry_policy=AGENT_RETRY)
    graph.add_node("tools", tools)
    graph.add_node("report", report)
    graph.add_edge(START, "agent")
    graph.add_conditional_edges("agent", after_agent, {"tools": "tools", "report": "report"})
    graph.add_edge("tools", "agent")
    graph.add_edge("report", END)
    return graph.compile(name=f"{spec.name}_specialist")
