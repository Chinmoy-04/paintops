"""Phase 12 tests: the model switch (default and per run), the models API, and the
fine-tuning dataset examples. No GPU and no model server: the server's model list is
stubbed where needed."""

from __future__ import annotations

import asyncio
import json
import operator
from typing import Annotated, Any, TypedDict

import pytest
from fastapi.testclient import TestClient
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send

from app.api import models as models_api
from app.config import get_settings
from app.schemas.finding import FindingDraft
from app.services import llm
from app.services.run_manager import RunManager

from tests.test_api import client, post_and_wait  # noqa: F401  (fixture)
from tests.test_time_travel import _booth03, _checkpoint_before, seeded  # noqa: F401  (fixture)


@pytest.fixture(autouse=True)
def _reset_default_model():
    yield
    llm.set_default_model(None)


@pytest.fixture
def real_mode(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()
    monkeypatch.setattr(models_api, "served_models", lambda: ["Qwen/Qwen2.5-3B-Instruct-AWQ", "paintops-ft"])
    yield
    get_settings.cache_clear()


def test_default_and_pinned_model(real_mode) -> None:
    assert llm.active_model() == get_settings().llm_model
    llm.set_default_model("paintops-ft")
    assert llm.active_model() == "paintops-ft" and llm.provider_name() == "paintops-ft"
    with llm.use_model("Qwen/Qwen2.5-3B-Instruct-AWQ"):
        assert llm.active_model() == "Qwen/Qwen2.5-3B-Instruct-AWQ"
        assert llm.get_chat_model().model_name == "Qwen/Qwen2.5-3B-Instruct-AWQ"
    assert llm.get_chat_model().model_name == "paintops-ft"
    # The supervisor and the critic stay on the base model, whatever the run's model.
    with llm.use_model("paintops-ft"):
        assert llm.get_chat_model(base=True).model_name == get_settings().llm_model


def test_demo_mode_ignores_the_switch() -> None:
    llm.set_default_model("paintops-ft")
    assert llm.provider_name() == llm.DEMO_PROVIDER


class _S(TypedDict, total=False):
    seen: Annotated[list[str], operator.add]


def test_pinned_model_reaches_sync_nodes_and_parallel_branches(real_mode) -> None:
    """LangGraph runs sync nodes in worker threads; the run's model must follow them."""

    def node(_: Any) -> dict[str, Any]:
        return {"seen": [llm.active_model()]}

    graph = StateGraph(_S)
    graph.add_node("first", node)
    graph.add_node("branch", node)
    graph.add_edge(START, "first")
    graph.add_conditional_edges("first", lambda _: [Send("branch", {}), Send("branch", {})])
    graph.add_edge("branch", END)
    compiled = graph.compile()

    async def run(model: str) -> list[str]:
        with llm.use_model(model):
            return (await compiled.ainvoke({"seen": []}))["seen"]

    async def both() -> tuple[list[str], list[str]]:
        return await asyncio.gather(run("paintops-ft"), run("base"))

    ft, base = asyncio.run(both())
    assert ft == ["paintops-ft"] * 3 and base == ["base"] * 3


def test_run_manager_fixes_the_model_at_start(real_mode) -> None:
    llm.set_default_model("paintops-ft")
    manager = RunManager(graph_getter=lambda: None)
    state: dict[str, Any] = {"event": {}}
    assert asyncio.run(manager._model_for("t", state)) == "paintops-ft"
    assert state["llm_model"] == "paintops-ft"  # kept in the run's state for the resume
    pinned = {"llm_model": "Qwen/Qwen2.5-3B-Instruct-AWQ"}
    assert asyncio.run(manager._model_for("t", pinned)) == "Qwen/Qwen2.5-3B-Instruct-AWQ"


def test_models_api_in_demo_mode(client: TestClient) -> None:  # noqa: F811
    info = client.get("/api/models").json()
    assert info["demo_mode"] is True and info["available"] == [llm.DEMO_PROVIDER]
    r = client.post("/api/models/default", json={"model": "paintops-ft"})
    assert r.status_code == 409 and "Demo mode" in r.json()["detail"]


def test_models_api_switch(real_mode) -> None:
    from app.main import app

    with TestClient(app) as c:
        assert c.get("/api/models").json()["available"] == ["Qwen/Qwen2.5-3B-Instruct-AWQ", "paintops-ft"]
        assert c.post("/api/models/default", json={"model": "nope"}).status_code == 409
        r = c.post("/api/models/default", json={"model": "paintops-ft"})
        assert r.status_code == 200 and r.json()["default"] == "paintops-ft"
    assert llm.default_model() == "paintops-ft"


def test_fork_with_a_model_is_refused_in_demo_mode(seeded: TestClient) -> None:  # noqa: F811
    original = post_and_wait(seeded, _booth03(31))["investigation_id"]
    cp = _checkpoint_before(seeded, original, "plan_investigation")
    r = seeded.post(f"/api/investigations/{original}/fork", json={"checkpoint_id": cp["checkpoint_id"], "model": "paintops-ft"})
    assert r.status_code == 409


def test_dataset_example_matches_what_the_specialist_saw(seeded: TestClient) -> None:  # noqa: F811
    from finetune.build_dataset import FINAL_TEXT, example, skip_reason, split_of

    original = post_and_wait(seeded, _booth03(32))["investigation_id"]
    detail = seeded.get(f"/api/investigations/{original}").json()
    agent = seeded.get(f"/api/investigations/{original}/agent").json() | {"investigation_id": original, "status": "approved"}
    finding = next(f for f in detail["findings"] if f["specialist"] == "environment")
    assert skip_reason(finding) is None
    assert skip_reason({**finding, "provider": "paintops-ft"}) == "not demo mode"
    assert skip_reason({**finding, "tool_calls": finding["tool_calls"][:1]}) == "tool not called"

    row = example(finding, agent)
    roles = [m["role"] for m in row["messages"]]
    calls = len(finding["tool_calls"])
    assert roles == ["system", "user", *(["assistant", "tool"] * calls), "assistant", "user", "assistant"]
    assert "BOOTH-03" in row["messages"][1]["content"]
    first_call = row["messages"][2]["tool_calls"][0]["function"]
    assert first_call["name"] == finding["tool_calls"][0]["name"] and isinstance(first_call["arguments"], dict)
    assert row["messages"][-3]["content"] == FINAL_TEXT
    target = FindingDraft.model_validate_json(row["messages"][-1]["content"])
    assert target.hypothesis == finding["hypothesis"] and target.confidence == finding["confidence"]
    assert {t["function"]["name"] for t in row["tools"]} == {"get_telemetry_window", "get_telemetry_baseline", "compare_telemetry"}
    # Every number of the target's deltas is copied from a tool result, not computed.
    from finetune.heldout import numbers
    results = " ".join(m["content"] for m in row["messages"] if m["role"] == "tool")
    assert numbers(target.hypothesis) <= numbers(results) | {"03"}
    assert split_of("QC-X-1") == split_of("QC-X-1") and split_of("QC-X-1") in {"train", "val", "test"}
    json.dumps(row)  # the example is plain JSON


def test_heldout_number_grounding_and_summary() -> None:
    from finetune.heldout import numbers, summary

    assert numbers("humidity 69.240% vs 50.2, delta +19.03 at BOOTH-03") == {"69.24", "50.2", "19.03"}
    rows = [
        {"tool_called": True, "tool_names_valid": True, "tool_args_valid": True, "tool_coverage": 1.0, "seconds": 1.0,
         "finding_valid": True, "confidence_error": 0.1, "false_alarm": True, "missed_signal": False,
         "reference_quiet": True, "numbers_grounded": True},
        {"tool_called": False, "tool_names_valid": False, "tool_args_valid": False, "tool_coverage": 0.0, "seconds": 3.0,
         "finding_valid": False},
    ]
    s = summary(rows)
    assert s["first_turn_tool_call"] == 0.5 and s["finding_valid"] == 0.5 and s["false_alarm"] == 1.0
    assert s["missed_signal"] is None and s["seconds_mean"] == 2.0


def test_compare_tool_matches_the_rule() -> None:
    from app.graph.specialists.environment import assess, compare

    window = {"booth_id": "BOOTH-03", "readings": 6, "humidity_pct": {"last_hour_mean": 61.3}, "airflow_m_s": {"last_hour_mean": 1.8},
              "temperature_c": {"last_hour_mean": 23.0}, "filter_dp_pa": {"last_hour_mean": 130.0}}
    baseline = {"readings": 40, "humidity_pct": {"mean": 50.1}, "airflow_m_s": {"mean": 2.05},
                "temperature_c": {"mean": 22.6}, "filter_dp_pa": {"mean": 128.0}}
    cmp = compare(window, baseline)
    assert cmp["humidity_pct"] == {"last_hour_mean": 61.3, "baseline_mean": 50.1, "delta": 11.2,
                                   "demo_signal_delta": 8.0, "beyond_demo_threshold": True}
    assert cmp["airflow_m_s"]["delta"] == -0.25 and cmp["airflow_m_s"]["beyond_demo_threshold"]
    event = {"booth_id": "BOOTH-03"}
    with_tool = assess(event, {"get_telemetry_window": window, "get_telemetry_baseline": baseline, "compare_telemetry": cmp})
    without = assess(event, {"get_telemetry_window": window, "get_telemetry_baseline": baseline})
    assert with_tool == without and "humidity up 11.2%" in with_tool.hypothesis


def test_balance_and_process_events() -> None:
    from finetune.collect import plan_events
    from finetune.train import balance

    def row(name: str, confidence: float) -> dict:
        return {"meta": {"specialist": name}, "messages": [{"role": "assistant", "content": json.dumps({"confidence": confidence})}]}

    rows = [row("process", 0.65)] + [row("process", 0.25)] * 9 + [row("history", 0.6)] * 5
    out = balance(rows, 0.3)
    assert sum(r["meta"]["specialist"] == "process" for r in out) == 13 and len(out) == 18
    plain = plan_events(20, 7)
    extra = plan_events(20, 7, process_events=10)
    assert extra[:20] == plain and {e["booth_id"] for e in extra[20:]} == {"BOOTH-05"}
