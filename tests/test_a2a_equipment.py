"""Phase 7A: the equipment specialist on Microsoft Agent Framework, over A2A."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Iterator

import httpx
import pytest
from a2a.types import Artifact, Part, Task, TaskState, TaskStatus
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import MemorySaver

from agents.equipment_maf import agent as maf_agent
from agents.equipment_maf.local_stack import _free_port, _serve
from app.config import get_settings
from app.database.repository import create_inspection_event, create_investigation
from app.database.seed import WINDOW_END, seed_plant
from app.database.session import Base, get_engine, get_session_factory, init_db
from app.graph.builder import build_graph, reset_compiled_graph
from app.graph.specialists import equipment, remote
from app.main import app
from app.schemas.event import InspectionEventCreate, event_timestamp
from app.tools import plant_context

KEY = {"X-PaintOps-Key": "paintops-dev-key"}


def _event(sample: dict, **overrides) -> dict:
    sample.update(booth_id="BOOTH-03", timestamp=WINDOW_END.isoformat() + "Z", model_confidence=0.93, **overrides)
    return sample


def _run(payload: dict, *, seed: bool = True) -> dict:
    """Run one event to its first stop; return the graph state's values."""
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
    graph = build_graph(checkpointer=MemorySaver())
    config = {"configurable": {"thread_id": thread_id}}
    event_json = InspectionEventCreate.model_validate(payload).model_dump(mode="json")
    graph.invoke({"event": event_json, "investigation_id": inv_id, "thread_id": thread_id}, config=config)
    return dict(graph.get_state(config).values)


def _equipment(values: dict) -> dict:
    return next(f for f in values["findings"] if f["specialist"] == "equipment")


@pytest.fixture
def a2a(monkeypatch: pytest.MonkeyPatch, a2a_stack_url: str) -> str:
    monkeypatch.setenv("EQUIPMENT_MODE", "a2a")
    monkeypatch.setenv("EQUIPMENT_A2A_URL", a2a_stack_url)
    get_settings.cache_clear()
    return a2a_stack_url


# -- the remote agent mirrors the local specialist -------------------------------------


def test_remote_agent_uses_the_local_prompt_and_demo_order() -> None:
    assert maf_agent.SYSTEM_PROMPT == equipment.SYSTEM_PROMPT
    local = equipment.demo_script({"booth_id": "BOOTH-03"})
    assert [(c["name"], {k: v for k, v in c["args"].items() if k != "booth_id"}) for c in local] == maf_agent.DEMO_SCRIPT
    assert {t.name for t in maf_agent.TOOLS} == remote.ALLOWED_TOOLS


def test_data_endpoints_return_what_the_local_tools_return(db_session) -> None:
    seed_plant(db_session)
    db_session.commit()
    as_of = WINDOW_END.isoformat() + "Z"
    with TestClient(app) as client:
        assert client.get("/api/booths/BOOTH-03/maintenance", params={"as_of": as_of}).status_code == 401
        maint = client.get("/api/booths/BOOTH-03/maintenance", params={"as_of": as_of, "limit": 10}, headers=KEY)
        mix = client.get("/api/booths/BOOTH-03/defect-mix", params={"as_of": as_of, "hours": 24}, headers=KEY)
        bad = client.get("/api/booths/BOOTH-03/defect-mix", params={"as_of": "yesterday"}, headers=KEY)
    when = event_timestamp({"timestamp": as_of})
    assert maint.json() == plant_context.maintenance_history(db_session, booth_id="BOOTH-03", as_of=when, limit=10)
    assert mix.json() == plant_context.booth_defect_mix(db_session, booth_id="BOOTH-03", as_of=when, hours=24.0)
    assert bad.status_code == 422


def test_agent_card_is_served(a2a: str) -> None:
    card = httpx.get(a2a.rstrip("/") + "/.well-known/agent-card.json").json()
    assert card["name"].startswith("PaintOps equipment specialist")
    assert card["supportedInterfaces"][0]["url"] == a2a
    assert card["skills"][0]["id"] == "equipment_check"


def test_a2a_finding_matches_local_mode(sample_event_payload: dict, a2a: str, monkeypatch) -> None:
    payload = _event(sample_event_payload, event_id="QC-A2A-SAME")
    remote_finding = _equipment(_run(dict(payload)))

    Base.metadata.drop_all(bind=get_engine())  # the same fresh plant for the local run
    init_db()
    monkeypatch.setenv("EQUIPMENT_MODE", "local")
    get_settings.cache_clear()
    local_finding = _equipment(_run(dict(payload)))

    assert remote_finding["provider"] == "a2a:demo_scripted"
    for key in ("status", "hypothesis", "confidence", "evidence", "tool_calls"):
        assert remote_finding[key] == local_finding[key], key
    assert "spray_nozzle overdue" in remote_finding["hypothesis"]


# -- failures become honest failed findings ----------------------------------------------


def test_remote_agent_down_gives_a_failed_finding_and_the_run_completes(
    sample_event_payload: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("EQUIPMENT_MODE", "a2a")
    monkeypatch.setenv("EQUIPMENT_A2A_URL", f"http://127.0.0.1:{_free_port()}/")  # nothing listens
    get_settings.cache_clear()
    values = _run(_event(sample_event_payload, event_id="QC-A2A-DOWN"))

    finding = _equipment(values)
    assert finding["status"] == "failed" and finding["confidence"] == 0.0
    assert finding["error"]
    others = [f for f in values["findings"] if f["specialist"] != "equipment"]
    assert others and all(f["status"] == "ok" for f in others)
    assert "equipment" in values["analysis"]["uncertainty"]
    assert values["route"] in {"monitor", "action_required"}  # the run still reached a decision


@pytest.fixture
def garbage_agent(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Something that answers HTTP 200 with nonsense where an A2A agent should be."""
    junk = FastAPI()

    @junk.api_route("/{path:path}", methods=["GET", "POST"])
    def anything(path: str) -> dict:
        return {"hello": "not an agent"}

    port = _free_port()
    with _serve(junk, port):
        monkeypatch.setenv("EQUIPMENT_MODE", "a2a")
        monkeypatch.setenv("EQUIPMENT_A2A_URL", f"http://127.0.0.1:{port}/")
        get_settings.cache_clear()
        yield


@pytest.mark.usefixtures("garbage_agent")
def test_garbage_reply_gives_a_failed_finding(sample_event_payload: dict) -> None:
    finding = _equipment(_run(_event(sample_event_payload, event_id="QC-A2A-JUNK")))
    assert finding["status"] == "failed" and finding["tool_calls"] == []


def test_slow_agent_hits_the_timeout(sample_event_payload: dict, a2a: str, monkeypatch) -> None:
    async def slow(path, params):
        await asyncio.sleep(3)
        return {}

    monkeypatch.setattr(maf_agent, "_plant_get", slow)
    monkeypatch.setattr(remote, "TIMEOUT_S", 0.5)
    finding = _equipment(_run(_event(sample_event_payload, event_id="QC-A2A-SLOW")))
    assert finding["status"] == "failed"
    assert "within" in finding["error"]


def _task(state: TaskState, *entries: object) -> Task:
    parts = [Part(text=e if isinstance(e, str) else json.dumps(e), media_type="application/json") for e in entries]
    return Task(id="t", context_id="c", status=TaskStatus(state=state), artifacts=[Artifact(artifact_id="a", parts=parts)])


@pytest.mark.parametrize(
    ("task", "why"),
    [
        (_task(TaskState.TASK_STATE_FAILED), "TASK_STATE_FAILED"),
        (_task(TaskState.TASK_STATE_COMPLETED, "{not json"), "not JSON"),
        (_task(TaskState.TASK_STATE_COMPLETED, {"kind": "poem", "call_id": "1"}), "unexpected entry"),
        (_task(TaskState.TASK_STATE_COMPLETED, {"kind": "tool_call", "name": "x"}), "call_id"),
        (
            _task(TaskState.TASK_STATE_COMPLETED, {"kind": "tool_call", "call_id": "1", "name": "drop_tables", "args": {}}),
            "does not know",
        ),
        (
            _task(
                TaskState.TASK_STATE_COMPLETED,
                {"kind": "tool_call", "call_id": "1", "name": "get_booth_defect_mix", "args": "booth 3"},
                {"kind": "tool_result", "call_id": "1", "result": {}},
            ),
            "does not validate",
        ),
    ],
)
def test_invalid_tool_logs_are_refused(task: Task, why: str) -> None:
    with pytest.raises(remote.RemoteAgentError, match=why):
        remote.parse_tool_log(task)


# -- "not checked" never reads as "nothing found" ----------------------------------------


def test_a_tool_the_remote_agent_skipped_is_reported_as_not_checked(
    sample_event_payload: dict, a2a: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(maf_agent, "DEMO_SCRIPT", maf_agent.DEMO_SCRIPT[:1])  # maintenance only
    finding = _equipment(_run(_event(sample_event_payload, event_id="QC-A2A-SKIP", defect_type="runs_sags")))

    assert finding["status"] == "ok"
    assert [t["name"] for t in finding["tool_calls"]] == ["get_maintenance_history"]
    assert "Not checked: get_booth_defect_mix" in finding["evidence"]
    assert "nothing found" not in finding["hypothesis"].lower()


def test_a_call_without_a_result_counts_as_not_run() -> None:
    task = _task(
        TaskState.TASK_STATE_COMPLETED,
        {"kind": "tool_call", "call_id": "1", "name": "get_maintenance_history", "args": {"booth_id": "BOOTH-03"}},
    )
    assert remote.parse_tool_log(task) == []


# -- the live view -----------------------------------------------------------------------


def test_live_stream_shows_the_remote_tool_steps(sample_event_payload: dict, a2a: str) -> None:
    from tests.test_api import follow

    reset_compiled_graph()
    payload = _event(sample_event_payload, event_id="QC-A2A-LIVE", defect_type="runs_sags")
    with TestClient(app) as client:
        r = client.post("/api/events", json=payload, headers=KEY)
        assert r.status_code == 202, r.text
        steps = [e["data"] for e in follow(client, r.json()["investigation_id"]) if "id" in e]
    reset_compiled_graph()

    remote_steps = [s for s in steps if s["kind"] in ("tool_call", "tool_result") and s["node"] == "equipment_agent"]
    assert [(s["kind"], s["payload"]["tool"]) for s in remote_steps] == [
        ("tool_call", "get_maintenance_history"),
        ("tool_result", "get_maintenance_history"),
        ("tool_call", "get_booth_defect_mix"),
        ("tool_result", "get_booth_defect_mix"),
    ]
    assert all(s["namespace"] == "equipment_agent" and s["payload"]["via"] == "a2a" for s in remote_steps)
    assert all(s["payload"]["ok"] for s in remote_steps if s["kind"] == "tool_result")
