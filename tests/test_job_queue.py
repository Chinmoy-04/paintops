"""Phase 13: runs through the Postgres job queue and a worker (RUN_EXECUTOR=queue)."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.config import get_settings
from app.database.models import RunJob
from app.database.repository import create_inspection_event, create_investigation
from app.database.session import get_session_factory
from app.graph.builder import open_graph, reset_compiled_graph
from app.schemas.decision import DecisionRequest
from app.services import job_queue, llm
from app.services.investigation_service import apply_decision, submit_event
from app.services.run_manager import RunManager
from app.services.scenarios import build_scenario_event
from app.worker import work


def _new_investigation() -> tuple[str, str]:
    session = get_session_factory()()
    try:
        event, _ = create_inspection_event(session, build_scenario_event(session, "booth07_dust"))
        inv = create_investigation(session, event_id=event.event_id)
        session.commit()
        return inv.investigation_id, inv.thread_id
    finally:
        session.close()


def test_claim_takes_each_job_once_and_finish_ends_the_wait() -> None:
    async def scenario() -> None:
        inv_id, thread_id = _new_investigation()
        manager = RunManager(graph_getter=lambda: None, executor="queue")
        waiting = manager.start(inv_id, thread_id, {"event": {}})
        assert manager.is_active(inv_id)
        # Another API pod, whose follower has not read the jobs yet, knows it too.
        other_pod = RunManager(graph_getter=lambda: None, executor="queue")
        assert other_pod.is_active(inv_id)
        with pytest.raises(ValueError, match="already has a run"):
            other_pod.start(inv_id, thread_id, {"event": {}})
        with pytest.raises(ValueError, match="already has a run"):
            manager.start(inv_id, thread_id, {"event": {}})

        job = job_queue.claim("w1")
        assert job is not None and job.status == "running" and job.worker == "w1"
        assert job_queue.claim("w2") is None  # taken: nothing left for a second worker
        assert job_queue.active_investigations() == {inv_id}

        job_queue.finish(job.job_id, "completed")
        assert await asyncio.wait_for(waiting, 5) == "completed"
        assert not manager.is_active(inv_id) and not other_pod.is_active(inv_id)
        assert job_queue.active_investigations() == set()

    asyncio.run(scenario())


def test_requeued_job_continues_from_its_checkpoint() -> None:
    inv_id, thread_id = _new_investigation()
    job_queue.enqueue(inv_id, thread_id, "start", {"event": {"x": 1}})
    job = job_queue.claim("w1")
    assert job is not None
    assert job_queue.requeue_running("w1") == 1
    again = job_queue.claim("w2")
    assert again is not None and again.job_id == job.job_id
    assert again.mode == "continue" and again.payload_json is None


def test_queue_mode_pins_the_shared_default_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()
    try:
        llm.set_default_model("paintops-ft")  # stored in app_settings: every pod sees it
        inv_id, thread_id = _new_investigation()

        async def scenario() -> None:
            manager = RunManager(graph_getter=lambda: None, executor="queue")
            manager.start(inv_id, thread_id, {"event": {}})

        asyncio.run(scenario())
        session = get_session_factory()()
        try:
            job = session.query(RunJob).one()
            assert job.payload_json["llm_model"] == "paintops-ft"
        finally:
            session.close()
    finally:
        llm.set_default_model(None)
        get_settings.cache_clear()


def test_worker_runs_queued_investigation_and_decision() -> None:
    """API side (queue mode + follower) and a worker in one event loop, as two pods would."""

    async def scenario() -> dict[str, Any]:
        reset_compiled_graph()
        async with open_graph():
            api = RunManager(executor="queue")
            api.start_follower(poll=0.05)
            stop = asyncio.Event()
            worker = asyncio.create_task(work(stop, "test-worker", idle_poll=0.05))
            try:
                session = get_session_factory()()
                try:
                    result = submit_event(session, build_scenario_event(session, "booth03_orange_peel"), api)
                    inv_id = result["investigation_id"]
                    feed = api.subscribe(inv_id)
                    kinds: list[str] = []
                    while "run_finished" not in kinds:
                        step = await asyncio.wait_for(feed.get(), 30)
                        kinds.append(step["kind"])
                    assert kinds[0] == "run_started" and "interrupt" in kinds

                    for _ in range(100):  # the job is marked done just after run_finished
                        if not api.is_active(inv_id):
                            break
                        await asyncio.sleep(0.05)
                    decision = DecisionRequest(decision="approved", reviewer="k8s-test")
                    response = await asyncio.wait_for(apply_decision(session, inv_id, decision, api), 30)
                    return {"status": response.status, "ticket": response.ticket_id, "jobs": session.query(RunJob).count()}
                finally:
                    session.close()
            finally:
                stop.set()
                await asyncio.wait_for(worker, 30)
                await api.shutdown()

    out = asyncio.run(scenario())
    assert out["status"] == "approved" and out["ticket"] and out["jobs"] == 2
