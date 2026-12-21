"""Run investigations as background asyncio tasks and stream their steps.

One RunManager lives for the life of the API process (created in the FastAPI
lifespan). For every run it:

1. streams the graph with `astream(stream_mode=["updates", "custom"], subgraphs=True)`,
2. turns each streamed item into a *step* and stores it in `investigation_steps`
   (so a client that connects late can replay it),
3. publishes the stored step to every live subscriber of that investigation, and a
   compact copy to subscribers of the plant-wide feed.

Steps have a per-investigation `seq` (1, 2, 3, ...). It is the SSE event id, so a
reconnecting client says where it stopped (`Last-Event-ID`) and gets only newer steps.

Phase 13, RUN_EXECUTOR=queue (Kubernetes): the API pods do not run graphs. `start` and
`resume` insert a job (app/services/job_queue.py) that a worker pod runs with an inline
RunManager of its own (app/worker.py). Each API pod follows the steps the workers store
(`_follow`) and publishes them to its subscribers, so the streams work unchanged.

Step kinds:
    run_started, run_finished, run_failed   lifecycle of one run (start or resume)
    node                                    a node finished (stream_mode "updates")
    interrupt                               the graph paused for a human decision
    tool_call, tool_result                  a specialist used a tool ("custom")
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Callable
from typing import Any

from langchain_core.messages import BaseMessage
from langgraph.types import Command, Interrupt

from app.database.models import InvestigationStep
from app.database.repository import add_audit_event, add_investigation_step, get_investigation, update_investigation
from app.config import get_settings
from app.database.session import get_session_factory
from app.graph.builder import get_compiled_graph
from app.observability.ids import bind_investigation, trace_id_for
from app.observability.metrics import RUN_SECONDS, RUNS, TOOL_CALLS, RunMetrics, exemplar
from app.observability.tracing import run_callbacks, run_metadata
from app.services import job_queue
from app.services.llm import default_model, provider_name, use_model

logger = logging.getLogger(__name__)

# A run (start or resume) has ended, so a stream with nothing else running can close.
END_KINDS = {"run_finished", "run_failed"}
# Queue mode: how far behind the newest step id the follower reads again. Ids come from a
# sequence, so a step can commit after one with a higher id; re-reading catches it.
FOLLOW_LOOKBACK = 200


def to_jsonable(value: Any) -> Any:
    """Make a streamed value safe to store as JSON and send over SSE."""
    if isinstance(value, BaseMessage):
        out: dict[str, Any] = {"type": value.type, "content": value.content}
        if getattr(value, "tool_calls", None):
            out["tool_calls"] = [{"name": c["name"], "args": c["args"]} for c in value.tool_calls]
        return out
    if isinstance(value, Interrupt):
        return {"id": value.id, "value": to_jsonable(value.value)}
    if isinstance(value, dict):
        return {str(k): to_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_jsonable(v) for v in value]
    if hasattr(value, "model_dump"):
        return to_jsonable(value.model_dump(mode="json"))
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return json.loads(json.dumps(value, default=str))


def step_to_dict(step: InvestigationStep) -> dict[str, Any]:
    return {
        "investigation_id": step.investigation_id,
        "seq": step.seq,
        "node": step.node,
        "namespace": step.namespace,
        "kind": step.kind,
        "payload": step.payload_json or {},
        "ts": step.ts.isoformat() if step.ts else None,
    }


def _node_of(namespace: tuple[str, ...]) -> str:
    """'environment_agent:1f3c...' -> 'environment_agent' (the parent-graph node)."""
    return namespace[0].split(":", 1)[0] if namespace else ""


class RunManager:
    """Starts and resumes graph runs as tasks; fans their steps out to subscribers."""

    def __init__(self, graph_getter: Callable[[], Any] = get_compiled_graph, executor: str | None = None) -> None:
        self._graph_getter = graph_getter
        self._tasks: dict[str, asyncio.Task[str]] = {}
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}
        self._feed_subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
        # Phase 13: "queue" hands runs to worker pods; "inline" runs them here.
        self.queued = (executor or get_settings().run_executor) == "queue"
        self._active: set[str] = set()  # queue mode: investigations with a queued/running job
        self._follower: asyncio.Task[None] | None = None

    # -- runs ---------------------------------------------------------------

    def start(self, investigation_id: str, thread_id: str, initial_state: dict[str, Any]) -> asyncio.Task[str]:
        """Start a new run in the background and return its task at once."""
        return self._spawn(investigation_id, thread_id, initial_state, "start")

    def resume(self, investigation_id: str, thread_id: str, decision: dict[str, Any]) -> asyncio.Task[str]:
        """Resume a run paused at human_review with the reviewer's decision."""
        return self._spawn(investigation_id, thread_id, Command(resume=decision), "resume")

    def is_active(self, investigation_id: str) -> bool:
        if investigation_id in self._tasks or investigation_id in self._active:
            return True
        # Queue mode: another API pod may have queued it since the follower last looked.
        # The jobs table is the answer every pod agrees on.
        return self.queued and job_queue.has_active_job(investigation_id)

    @property
    def active_count(self) -> int:
        return len(self._active) if self.queued else len(self._tasks)

    def _spawn(self, investigation_id: str, thread_id: str, graph_input: Any, mode: str) -> asyncio.Task[str]:
        if self.is_active(investigation_id):
            raise ValueError(f"Investigation {investigation_id} already has a run in progress.")
        if self.queued:
            return self._enqueue(investigation_id, thread_id, graph_input, mode)
        task = asyncio.create_task(
            self._run(investigation_id, thread_id, graph_input, mode), name=f"run-{investigation_id}"
        )
        self._tasks[investigation_id] = task
        return task

    async def _run(self, investigation_id: str, thread_id: str, graph_input: Any, mode: str) -> str:
        """Stream one run to the end. Returns the investigation's final status. Never raises
        (except on cancellation): a failure is recorded and published as `run_failed`."""
        model = await self._model_for(thread_id, graph_input)
        with bind_investigation(investigation_id), use_model(model):
            return await self._run_observed(investigation_id, thread_id, graph_input, mode)

    async def _model_for(self, thread_id: str, graph_input: Any) -> str | None:
        """Phase 12: a new run takes the current default model and keeps it in its state;
        a resume or a fork continues with the model in its thread's state."""
        if get_settings().demo_mode:
            return None
        if isinstance(graph_input, dict):
            graph_input.setdefault("llm_model", default_model())
            return graph_input["llm_model"]
        try:
            snap = await self._graph_getter().aget_state({"configurable": {"thread_id": thread_id}})
        except Exception:  # noqa: BLE001 - the run itself will report a broken thread
            logger.exception("Could not read the run's model; using the default")
            return default_model()
        return (snap.values or {}).get("llm_model") or default_model()

    async def _run_observed(self, investigation_id: str, thread_id: str, graph_input: Any, mode: str) -> str:
        trace_id = trace_id_for(investigation_id)
        usage = RunMetrics(model=provider_name(), trace_id=trace_id)
        config = {
            "configurable": {"thread_id": thread_id},
            # Phase 8: Langfuse spans (when tracing is on) and Prometheus timings.
            "callbacks": [*run_callbacks(investigation_id), usage],
            "metadata": run_metadata(investigation_id, mode=mode),
            "run_name": "investigation",
        }
        started = time.perf_counter()
        logger.info("run started", extra={"mode": mode})
        try:
            await self._emit(investigation_id, "", "run", "run_started", {"mode": mode, "trace_id": trace_id})
            graph = self._graph_getter()
            async for namespace, stream_mode, chunk in graph.astream(
                graph_input, config, stream_mode=["updates", "custom"], subgraphs=True
            ):
                ns = "|".join(namespace)
                if stream_mode == "custom":
                    kind = str(chunk.get("type", "custom")) if isinstance(chunk, dict) else "custom"
                    node = _node_of(namespace)
                    if not ns and isinstance(chunk, dict) and chunk.get("specialist"):
                        # A remote specialist (Phase 7A) emits from its parent-graph node,
                        # not from a subgraph: file the step under that node.
                        node = ns = f"{chunk['specialist']}_agent"
                    if kind == "tool_result":
                        TOOL_CALLS.labels(
                            specialist=str(chunk.get("specialist")),
                            tool=str(chunk.get("tool")),
                            outcome="ok" if chunk.get("ok") else "error",
                        ).inc()
                    await self._emit(investigation_id, ns, node, kind, to_jsonable(chunk))
                    continue
                for node, update in chunk.items():
                    if node == "__interrupt__":
                        interrupts = to_jsonable(update)
                        # Phase 11: the labelling queue pauses in label_image, reviews in human_review.
                        labelling = any((i.get("value") or {}).get("type") == "label_required" for i in interrupts)
                        paused_in = "label_image" if labelling else "human_review"
                        await self._emit(investigation_id, ns, paused_in, "interrupt", {"interrupts": interrupts})
                    else:
                        # Inside a specialist subgraph, name the step after the inner node.
                        await self._emit(investigation_id, ns, node, "node", to_jsonable(update or {}))
            status = await asyncio.to_thread(self._status, investigation_id)
            seconds = time.perf_counter() - started
            RUNS.labels(mode=mode, status=status).inc()
            RUN_SECONDS.labels(mode=mode).observe(seconds, exemplar=exemplar(trace_id))
            # Stored with the step, so the Observability page works from the database.
            summary = {"mode": mode, "status": status, "duration_s": round(seconds, 3), "trace_id": trace_id, **usage.summary()}
            await self._emit(investigation_id, "", "run", "run_finished", summary)
            logger.info("run finished", extra={k: v for k, v in summary.items() if k != "trace_id"})
            return status
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            logger.exception("Run (%s) failed for %s", mode, investigation_id)
            RUNS.labels(mode=mode, status="failed").inc()
            action = "investigation_failed" if mode == "start" else "resume_failed"
            await asyncio.to_thread(self._mark_failed, investigation_id, action, exc)
            try:
                await self._emit(
                    investigation_id, "", "run", "run_failed", {"mode": mode, "error": f"{type(exc).__name__}: {exc}"}
                )
            except Exception:  # noqa: BLE001
                logger.exception("Could not record run_failed for %s", investigation_id)
            return "failed"
        finally:
            self._tasks.pop(investigation_id, None)

    # -- queue mode (Phase 13) -------------------------------------------------

    def _enqueue(self, investigation_id: str, thread_id: str, graph_input: Any, mode: str) -> asyncio.Task[str]:
        """Insert the job and return a task that ends with the run's final status."""
        if isinstance(graph_input, Command):
            payload = graph_input.resume
        else:
            payload = graph_input
            # The model is fixed here, where the switch was used, not in the worker.
            if isinstance(payload, dict) and not get_settings().demo_mode:
                payload.setdefault("llm_model", default_model())
        job_id = job_queue.enqueue(investigation_id, thread_id, mode, payload)
        logger.info("run queued", extra={"investigation_id": investigation_id, "job_id": job_id, "mode": mode})
        return asyncio.create_task(self._wait_for_job(job_id), name=f"job-{job_id}")

    @staticmethod
    async def _wait_for_job(job_id: int, poll: float = 0.25) -> str:
        while True:
            status, result = await asyncio.to_thread(job_queue.job_state, job_id)
            if status == "done":
                return result or "unknown"
            await asyncio.sleep(poll)

    def start_follower(self, poll: float = 0.5) -> None:
        """Queue mode: publish the steps workers store, and track which runs are active."""
        if self.queued and self._follower is None:
            self._follower = asyncio.create_task(self._follow(poll), name="step-follower")

    async def _follow(self, poll: float) -> None:
        last = await asyncio.to_thread(job_queue.last_step_id)
        seen: dict[int, None] = {}  # recently published step ids, oldest first
        while True:
            try:
                # Active runs first, steps second: a run that has just ended stored its
                # run_finished step before its job was marked done, so it is read here.
                active = await asyncio.to_thread(job_queue.active_investigations)
                rows = await asyncio.to_thread(job_queue.steps_after, max(last - FOLLOW_LOOKBACK, 0))
                self._active = active
                for row in rows:
                    if row.step_id in seen:
                        continue
                    seen[row.step_id] = None
                    last = max(last, row.step_id)
                    self._publish(step_to_dict(row))
                while len(seen) > 4 * FOLLOW_LOOKBACK:
                    seen.pop(next(iter(seen)))
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - a database blip must not end the follower
                logger.exception("Step follower failed; retrying")
            await asyncio.sleep(poll)

    async def shutdown(self) -> None:
        """Cancel runs still in progress (API shutdown). A cancelled run stays `processing`."""
        if self._follower is not None:
            self._follower.cancel()
            await asyncio.gather(self._follower, return_exceptions=True)
            self._follower = None
        tasks = list(self._tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    # -- persistence --------------------------------------------------------

    @staticmethod
    def _store(investigation_id: str, namespace: str, node: str, kind: str, payload: dict[str, Any]) -> dict[str, Any]:
        session = get_session_factory()()
        try:
            step = add_investigation_step(
                session,
                investigation_id=investigation_id,
                node=node[:64],
                kind=kind,
                payload=payload,
                namespace=namespace[:256],
            )
            session.commit()
            return step_to_dict(step)
        finally:
            session.close()

    @staticmethod
    def _status(investigation_id: str) -> str:
        session = get_session_factory()()
        try:
            inv = get_investigation(session, investigation_id)
            return inv.status if inv else "unknown"
        finally:
            session.close()

    @staticmethod
    def _mark_failed(investigation_id: str, action: str, exc: Exception) -> None:
        session = get_session_factory()()
        try:
            inv = get_investigation(session, investigation_id)
            if inv:
                update_investigation(session, inv, status="failed")
            add_audit_event(
                session, investigation_id=investigation_id, node_name="api", action=action, details={"error": str(exc)}
            )
            session.commit()
        finally:
            session.close()

    async def _emit(self, investigation_id: str, namespace: str, node: str, kind: str, payload: Any) -> None:
        if not isinstance(payload, dict):
            payload = {"value": payload}
        # SQLAlchemy is synchronous: run it in a worker thread so the event loop
        # (and every other stream) keeps moving.
        step = await asyncio.to_thread(self._store, investigation_id, namespace, node, kind, payload)
        self._publish(step)

    # -- subscribers ----------------------------------------------------------

    def _publish(self, step: dict[str, Any]) -> None:
        for queue in self._subscribers.get(step["investigation_id"], set()):
            queue.put_nowait(step)
        if step["namespace"] == "" and self._feed_subscribers:
            item = {
                "investigation_id": step["investigation_id"],
                "seq": step["seq"],
                "node": step["node"],
                "kind": step["kind"],
                "ts": step["ts"],
            }
            if "status" in step["payload"]:
                item["status"] = step["payload"]["status"]
            for queue in self._feed_subscribers:
                queue.put_nowait(item)

    def subscribe(self, investigation_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._subscribers.setdefault(investigation_id, set()).add(queue)
        return queue

    def unsubscribe(self, investigation_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        queues = self._subscribers.get(investigation_id)
        if queues is not None:
            queues.discard(queue)
            if not queues:
                del self._subscribers[investigation_id]

    def subscribe_feed(self) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._feed_subscribers.add(queue)
        return queue

    def unsubscribe_feed(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._feed_subscribers.discard(queue)


_manager: RunManager | None = None


def set_run_manager(manager: RunManager | None) -> None:
    global _manager
    _manager = manager


def get_run_manager() -> RunManager:
    if _manager is None:
        raise RuntimeError("The RunManager is not running; it is created in the app lifespan.")
    return _manager
