"""Phase 10 tests: long-term memory, the dynamic supervisor, the critic and draft edits."""

from __future__ import annotations

import os
from typing import Any

import pytest
from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import Command

from app.config import get_settings
from app.database.repository import create_inspection_event, create_investigation, get_ticket_for_investigation
from app.database.seed import WINDOW_END, seed_plant
from app.database.session import get_session_factory
from app.graph import critic, supervisor
from app.graph.builder import build_graph
from app.graph.specialists import specialist_graph
from app.graph.specialists.base import Assessment
from app.memory.cases import CASES, known_issues_ns, remember_outcome
from app.memory.store import memory_store
from app.schemas.event import InspectionEventCreate
from app.tools import plant_context

from tests.test_multi_agent import _audit_actions


@pytest.fixture(autouse=True)
def _fresh_specialists():
    specialist_graph.cache_clear()
    yield
    specialist_graph.cache_clear()


@pytest.fixture
def store():
    return memory_store()


def _booth03(n: int) -> dict[str, Any]:
    return {
        "event_id": f"QC-MEM-{n}",
        "timestamp": WINDOW_END.isoformat() + "Z",
        "plant_id": "PLANT-01",
        "production_line": "PAINT-LINE-01",
        "booth_id": "BOOTH-03",
        "body_id": f"CAR-MEM-{n}",
        "defect_type": "orange_peel",
        "model_confidence": 0.93,
        "telemetry": {},
        "source": "synthetic_cv_inspection",
    }


def _run(payload: dict, store: Any, *, seed: bool = False) -> tuple[Any, dict, str]:
    session = get_session_factory()()
    try:
        if seed:
            seed_plant(session)
        event, _ = create_inspection_event(session, InspectionEventCreate.model_validate(payload))
        inv = create_investigation(session, event_id=event.event_id)
        session.commit()
        inv_id, thread_id = inv.investigation_id, inv.thread_id
    finally:
        session.close()
    graph = build_graph(checkpointer=MemorySaver(), store=store)
    config = {"configurable": {"thread_id": thread_id}}
    graph.invoke(
        {
            "event": InspectionEventCreate.model_validate(payload).model_dump(mode="json"),
            "investigation_id": inv_id,
            "thread_id": thread_id,
        },
        config=config,
    )
    return graph, config, inv_id


def _decide(graph: Any, config: dict, decision: str, comment: str = "", **extra: Any) -> dict:
    graph.invoke(
        Command(resume={"decision": decision, "reviewer": "qm_demo", "comment": comment, **extra}), config=config
    )
    return graph.get_state(config).values


def test_outcome_is_remembered_and_recalled_by_the_next_investigation(store: Any) -> None:
    graph, config, first = _run(_booth03(1), store, seed=True)
    assert graph.get_state(config).values["memories"] == {"similar_cases": [], "known_issues": []}
    _decide(graph, config, "approved")

    case = store.get(CASES, first)
    assert case is not None and case.value["outcome"] == "approved" and case.value["ticket_id"]
    issue = store.get(known_issues_ns("BOOTH-03"), "orange_peel").value
    assert (issue["approved"], issue["rejected"], issue["monitored"]) == (1, 0, 0)
    assert ("notify", "memory_written") in _audit_actions(first)

    graph2, config2, second = _run(_booth03(2), store)
    values = graph2.get_state(config2).values
    recalled = values["memories"]["similar_cases"]
    assert [c["investigation_id"] for c in recalled] == [first]
    assert recalled[0]["score"] >= 0.5 and recalled[0]["outcome"] == "approved"
    assert values["memories"]["known_issues"][0]["defect_type"] == "orange_peel"
    # The history specialist recalled the same case through its tool (store inside the subgraph).
    history = next(f for f in values["findings"] if f["specialist"] == "history")
    tool = next(t for t in history["tool_calls"] if t["name"] == "recall_similar_cases")
    assert tool["result"]["count"] == 1
    assert "known issue recurring" in history["hypothesis"]


def test_monitored_outcome_is_remembered(store: Any, sample_event_payload: dict) -> None:
    sample_event_payload.update(event_id="QC-MEM-MON", model_confidence=0.7)
    graph, config, inv = _run(sample_event_payload, store)
    assert graph.get_state(config).values["route"] == "monitor"
    assert store.get(CASES, inv).value["outcome"] == "monitored"


def test_disputed_case_brings_a_second_round_and_a_critic_send_back(store: Any) -> None:
    graph, config, first = _run(_booth03(1), store, seed=True)
    _decide(graph, config, "rejected", "Nozzle was cleaned this morning; check the humidity again.")
    assert store.get(CASES, first).value["review_comment"].startswith("Nozzle")

    graph2, config2, second = _run(_booth03(2), store)
    values = graph2.get_state(config2).values
    assert values["plan"]["second_round"] == ["environment", "equipment"]
    assert values["critique_round"] == 2  # two critic passes: one send-back, then through
    rounds = [f["specialist"] for f in values["findings"]]
    assert rounds.count("environment") == 2 and rounds.count("equipment") == 2 and rounds.count("process") == 1
    critiques = [a for a in _audit_actions(second) if a == ("critique", "analysis_critiqued")]
    assert len(critiques) == 2
    assert any("sent back for one more round (done): environment, equipment" in e for e in values["analysis"]["evidence"])
    assert len(values["reviewed_findings"]) == 4  # one per specialist, not one per round


def test_critic_sends_a_failed_specialist_back_once(store: Any, sample_event_payload: dict, monkeypatch) -> None:
    calls = {"n": 0}

    def broken(*args: Any, **kwargs: Any):
        calls["n"] += 1
        raise ConnectionError("telemetry historian unreachable")

    monkeypatch.setattr(plant_context, "telemetry_window", broken)
    sample_event_payload.update(event_id="QC-MEM-FAIL", model_confidence=0.7)
    graph, config, _ = _run(sample_event_payload, store)
    values = graph.get_state(config).values
    assert calls["n"] == 2  # first round + the one send-back, never a third
    assert values["critique_round"] == 2
    assert any("still missing after the send-back" in i["detail"] for i in values["critique"]["issues"])
    assert "The critic found checks still missing." in values["analysis"]["uncertainty"]
    assert values["route"] == "monitor"


def test_critic_lowers_a_claim_its_tools_do_not_support(monkeypatch) -> None:
    class Stub:
        @staticmethod
        def assess(event: dict, results: dict) -> Assessment:
            return Assessment(hypothesis="no drift found", confidence=0.2, evidence=[])

    monkeypatch.setitem(critic.SPECS, "environment", Stub())
    finding = {
        "specialist": "environment",
        "status": "ok",
        "hypothesis": "Humidity caused it (see SOP-PAINT-099).",
        "confidence": 0.9,
        "evidence": ["humidity 90%"],
        "tool_calls": [{"name": "get_telemetry_window", "args": {}, "result": {"readings": 3}}],
    }
    state = {
        "event": {"booth_id": "BOOTH-01"},
        "findings": [finding],
        "analysis": {"citation_flags": [{"doc_id": "SOP-PAINT-099", "removed": False, "reason": "x"}]},
    }
    verdict = critic.review(state)
    reviewed = verdict["reviewed_findings"][0]
    assert reviewed["confidence"] == 0.2 and reviewed["confidence_before_critic"] == 0.9
    assert {i["kind"] for i in verdict["issues"]} == {"unsupported_claim"}
    assert verdict["send_back"] == {}


def test_critic_never_raises_severity() -> None:
    assert critic.cap_severity("high", "medium") == "medium"
    assert critic.cap_severity("low", "medium") == "low"


def test_supervisor_adds_but_never_removes(monkeypatch) -> None:
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()
    monkeypatch.setattr(
        supervisor,
        "model_additions",
        lambda state, base: supervisor.PlanAddition(add=["bogus", "history"], second_round=["process", "nope"], reason="r"),
    )
    out = supervisor.plan({"event": {"defect_type": "runs_sags"}, "recurrence_count": 0})
    assert out["planned"] == ["equipment", "process", "history"]
    assert out["plan"]["second_round"] == ["process"]
    assert out["plan"]["source"] == "rules+model"

    def fails(state, base):
        raise ValueError("not JSON")

    monkeypatch.setattr(supervisor, "model_additions", fails)
    out = supervisor.plan({"event": {"defect_type": "runs_sags"}, "recurrence_count": 0})
    assert out["planned"] == ["equipment", "process"] and "not JSON" in out["plan"]["error"]


def test_fork_writes_no_memory(store: Any) -> None:
    assert remember_outcome(store, {"investigation_id": "F1", "fork_of": "I1", "event": {}}) is None
    assert store.search(CASES) == []


def test_reviewer_edits_the_draft_and_approves(store: Any) -> None:
    graph, config, inv = _run(_booth03(1), store, seed=True)
    draft = graph.get_state(config).values["ticket_draft"]
    values = _decide(
        graph, config, "approved", ticket_draft={"title": "Clean BOOTH-03 nozzles and log humidity", "priority": "high"}
    )
    assert values["ticket_draft"]["title"] == "Clean BOOTH-03 nozzles and log humidity"
    assert values["ticket_draft"]["description"] == draft["description"]
    session = get_session_factory()()
    try:
        ticket = get_ticket_for_investigation(session, inv)
        assert ticket.title == "Clean BOOTH-03 nozzles and log humidity" and ticket.priority == "high"
    finally:
        session.close()
    assert ("human_review", "draft_edited") in _audit_actions(inv)


def test_invalid_draft_edit_is_ignored_and_recorded(store: Any) -> None:
    graph, config, inv = _run(_booth03(1), store, seed=True)
    draft = graph.get_state(config).values["ticket_draft"]
    values = _decide(graph, config, "approved", ticket_draft={"priority": "urgent"})
    assert values["ticket_draft"] == draft
    assert ("human_review", "draft_edit_invalid") in _audit_actions(inv)


@pytest.mark.skipif(not os.environ.get("PAINTOPS_TEST_DATABASE_URL"), reason="needs Postgres with pgvector")
def test_postgres_store_searches_by_meaning() -> None:
    # The sync store with the same index config as the API's async one: async psycopg
    # cannot run on Windows' default event loop, the sync driver can.
    from langgraph.store.postgres import PostgresStore

    from app.graph.builder import postgres_conninfo
    from app.memory.store import index_config

    with PostgresStore.from_conn_string(postgres_conninfo(get_settings().database_url), index=index_config()) as pg:
        pg.setup()  # needs the pgvector extension
        pg.put(("t",), "a", {"text": "orange peel at BOOTH-03 on PAINT-LINE-01"})
        pg.put(("t",), "b", {"text": "color mismatch at BOOTH-06 on PAINT-LINE-02"})
        hits = pg.search(("t",), query="orange peel at BOOTH-04", limit=2)
    assert [h.key for h in hits][0] == "a"


def test_a_worse_second_round_does_not_erase_the_first_finding() -> None:
    from app.memory.cases import latest_findings

    good = {"specialist": "equipment", "status": "ok", "confidence": 0.75, "tool_calls": [{"name": "t"}], "round": 1}
    worse = {"specialist": "equipment", "status": "ok", "confidence": 0.7, "tool_calls": [], "round": 2}
    better = {"specialist": "equipment", "status": "ok", "confidence": 0.6, "tool_calls": [{"name": "t"}], "round": 2}
    assert latest_findings([good, worse])[0]["round"] == 1
    assert latest_findings([good, better])[0] is better
    failed = {"specialist": "equipment", "status": "failed", "confidence": 0.0, "tool_calls": []}
    assert latest_findings([failed, worse])[0] is worse


def test_critic_lowers_a_finding_that_called_no_tool(monkeypatch) -> None:
    class Stub:
        @staticmethod
        def assess(event: dict, results: dict) -> Assessment:
            return Assessment(hypothesis="not assessed", confidence=0.0, evidence=["Not checked: t"])

    monkeypatch.setitem(critic.SPECS, "equipment", Stub())
    finding = {"specialist": "equipment", "status": "ok", "hypothesis": "Nozzle wear.", "confidence": 0.7,
               "evidence": ["Not checked: t", "nozzle worn"], "tool_calls": []}
    verdict = critic.review({"event": {}, "findings": [finding], "analysis": {}})
    assert verdict["reviewed_findings"][0]["confidence"] == 0.0
    assert "equipment" in verdict["send_back"]


def test_model_critic_flag_alone_does_not_lower(monkeypatch) -> None:
    class Stub:
        @staticmethod
        def assess(event: dict, results: dict) -> Assessment:
            return Assessment(hypothesis="humidity up", confidence=0.75, evidence=[])

    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()
    monkeypatch.setitem(critic.SPECS, "environment", Stub())
    monkeypatch.setattr(critic, "model_review", lambda findings: [critic.ModelIssue(specialist="environment", claim="c", problem="p")])
    finding = {"specialist": "environment", "status": "ok", "hypothesis": "Humidity up.", "confidence": 0.75,
               "evidence": ["humidity +20%"], "tool_calls": [{"name": "get_telemetry_window", "result": {}}]}
    verdict = critic.review({"event": {}, "findings": [finding], "analysis": {}})
    assert verdict["reviewed_findings"][0]["confidence"] == 0.75
    assert [i["kind"] for i in verdict["issues"]] == ["model_note"]
