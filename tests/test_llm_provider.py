"""Phase 5 tests: the real-model path (DEMO_MODE=false) without a GPU.

A stand-in chat model plays the real model's part: it makes the scripted tool calls,
then answers the finding request with whatever JSON the test chooses.
"""

from __future__ import annotations

import json
from typing import Any

import pytest
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_openai import ChatOpenAI

from app.config import get_settings
from app.graph.specialists import base as specialist_base
from app.services.llm import ScriptedChatModel, get_chat_model, provider_name

from tests.test_multi_agent import _start

VALID = json.dumps(
    {
        "hypothesis": "Booth humidity above the demo band may be causing orange peel.",
        "confidence": 0.7,
        "evidence": ["humidity 72% vs 60% demo limit"],
    }
)


class FindingWriter(ScriptedChatModel):
    """Answers the finding request: `first` before any repair message, `repaired` after."""

    first: str = VALID
    repaired: str = VALID
    calls: list[int] = []

    def _generate(self, messages: list[BaseMessage], *args: Any, **kwargs: Any) -> ChatResult:
        self.calls.append(1)
        asked_to_repair = any(
            isinstance(m, HumanMessage) and str(m.content).startswith("That reply was not valid") for m in messages
        )
        text = self.repaired if asked_to_repair else self.first
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=text))])


@pytest.fixture
def real_mode(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()

    def use(writer: FindingWriter) -> FindingWriter:
        def model(*, demo_script=None):
            # Tool turns get the scripted model; the finding request (no script) gets the writer.
            return ScriptedChatModel(script=list(demo_script)) if demo_script is not None else writer

        monkeypatch.setattr(specialist_base, "get_chat_model", model)
        return writer

    return use


def test_real_mode_returns_chat_openai_at_llm_base_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEMO_MODE", "false")
    monkeypatch.setenv("LLM_BASE_URL", "http://vllm:8000/v1")
    monkeypatch.setenv("LLM_MODEL", "Qwen/Qwen2.5-3B-Instruct-AWQ")
    get_settings.cache_clear()

    model = get_chat_model()
    assert isinstance(model, ChatOpenAI)
    assert model.openai_api_base == "http://vllm:8000/v1"
    assert model.model_name == "Qwen/Qwen2.5-3B-Instruct-AWQ"
    assert provider_name() == "Qwen/Qwen2.5-3B-Instruct-AWQ"


def test_model_written_finding_is_used(real_mode, sample_event_payload: dict) -> None:
    writer = real_mode(FindingWriter(calls=[]))
    sample_event_payload.update(event_id="QC-REAL-1")
    graph, config, _ = _start(sample_event_payload)

    findings = graph.get_state(config).values["findings"]
    assert findings and all(f["status"] == "ok" for f in findings)
    for f in findings:
        assert f["hypothesis"] == json.loads(VALID)["hypothesis"]
        assert f["confidence"] == 0.7
        assert "humidity 72% vs 60% demo limit" in f["evidence"]
        assert f["tool_calls"]  # the tool loop still ran
        assert f["provider"] == get_settings().llm_model
    assert len(writer.calls) == len(findings)  # valid first time: no repair


def test_invalid_finding_is_repaired_once(real_mode, sample_event_payload: dict) -> None:
    writer = real_mode(FindingWriter(first="Sure! The cause is humidity.", calls=[]))
    sample_event_payload.update(event_id="QC-REAL-2")
    graph, config, _ = _start(sample_event_payload)

    findings = graph.get_state(config).values["findings"]
    assert all(f["status"] == "ok" and f["confidence"] == 0.7 for f in findings)
    assert len(writer.calls) == 2 * len(findings)


def test_finding_still_invalid_after_repair_fails_honestly(real_mode, sample_event_payload: dict) -> None:
    bad = json.dumps({"hypothesis": "humidity", "confidence": 1.4, "evidence": []})
    writer = real_mode(FindingWriter(first=bad, repaired=bad, calls=[]))
    sample_event_payload.update(event_id="QC-REAL-3")
    graph, config, _ = _start(sample_event_payload)

    values = graph.get_state(config).values
    assert all(f["status"] == "failed" and f["confidence"] == 0.0 for f in values["findings"])
    assert all("after one repair" in f["error"] for f in values["findings"])
    assert len(writer.calls) == 2 * len(values["findings"])  # exactly one repair, no more
    assert values["route"] in {"monitor", "action_required"}  # the run still reached a decision


def test_json_is_found_inside_prose_and_fences() -> None:
    wrapped = f"Here is my finding:\n```json\n{VALID}\n```"
    assert specialist_base._json_object(wrapped) == VALID


def test_unanswered_tool_request_is_dropped_before_the_finding_request(real_mode) -> None:
    writer = real_mode(FindingWriter(calls=[]))
    seen: list[list[BaseMessage]] = []
    original = FindingWriter._generate

    def spy(self, messages, *args, **kwargs):
        seen.append(messages)
        return original(self, messages, *args, **kwargs)

    pending = AIMessage(content="", tool_calls=[{"name": "x", "args": {}, "id": "c1", "type": "tool_call"}])
    try:
        FindingWriter._generate = spy  # type: ignore[method-assign]
        specialist_base.draft_finding([HumanMessage(content="brief"), pending])
    finally:
        FindingWriter._generate = original  # type: ignore[method-assign]
    assert writer.calls and not any(getattr(m, "tool_calls", None) for m in seen[0])
