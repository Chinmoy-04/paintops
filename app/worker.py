"""Phase 13: the investigation worker. `python -m app.worker`

With RUN_EXECUTOR=queue the API pods only queue runs (app/services/job_queue.py). Each
worker takes up to WORKER_CONCURRENCY jobs at a time and runs them with an inline
RunManager: the same code path as the API in Compose, so steps, metrics, traces and the
audit log are the same. Workers and API pods then scale separately: more workers for
more investigations at once, more API pods for more readers.

Prometheus scrapes the worker's run metrics on WORKER_METRICS_PORT; the same port is
its liveness check. On SIGTERM (a rolling update, a scale-down) it takes no new job,
waits up to WORKER_DRAIN_SECONDS for its runs, then puts the rest back in the queue.
"""

from __future__ import annotations

import asyncio
import logging
import os
import signal
import socket

from langgraph.types import Command
from prometheus_client import start_http_server

from app.config import get_settings
from app.database.models import RunJob
from app.database.session import init_db
from app.graph.builder import open_graph
from app.observability.logs import setup_logging
from app.observability.metrics import RUNS_IN_PROGRESS
from app.observability.tracing import init_tracing, shutdown_tracing
from app.services import job_queue
from app.services.run_manager import RunManager

logger = logging.getLogger("paintops.worker")


async def run_job(manager: RunManager, job: RunJob) -> str:
    """Run one job to the end and record its result."""
    if job.mode == "resume":
        task = manager.resume(job.investigation_id, job.thread_id, job.payload_json or {})
    else:  # start (payload None: a fork) or continue (a job another worker gave back)
        task = manager._spawn(job.investigation_id, job.thread_id, job.payload_json, job.mode)
    result = await task
    await asyncio.to_thread(job_queue.finish, job.job_id, result)
    return result


async def work(stop: asyncio.Event, worker: str, idle_poll: float = 0.5) -> None:
    settings = get_settings()
    async with open_graph():
        manager = RunManager(executor="inline")
        RUNS_IN_PROGRESS.set_function(lambda: manager.active_count)
        running: set[asyncio.Task[str]] = set()
        logger.info("worker started", extra={"worker": worker, "concurrency": settings.worker_concurrency})
        while not stop.is_set():
            job = None
            if len(running) < settings.worker_concurrency:
                job = await asyncio.to_thread(job_queue.claim, worker)
            if job is not None:
                logger.info("job taken", extra={"job_id": job.job_id, "investigation_id": job.investigation_id, "mode": job.mode})
                task = asyncio.create_task(run_job(manager, job), name=f"job-{job.job_id}")
                running.add(task)
                task.add_done_callback(running.discard)
                continue
            # Nothing to take (or full): wait for a free slot, the next poll, or SIGTERM.
            waiters = [asyncio.create_task(stop.wait()), *running]
            await asyncio.wait(waiters, timeout=idle_poll, return_when=asyncio.FIRST_COMPLETED)
            waiters[0].cancel()

        if running:
            logger.info("draining", extra={"runs": len(running), "seconds": settings.worker_drain_seconds})
            _, left = await asyncio.wait(running, timeout=settings.worker_drain_seconds)
            if left:
                await manager.shutdown()  # cancels them; their jobs are still "running"
        requeued = await asyncio.to_thread(job_queue.requeue_running, worker)
        logger.info("worker stopped", extra={"requeued": requeued})


def main() -> None:
    settings = get_settings()
    setup_logging(settings.log_level)
    init_db()
    init_tracing(settings)
    start_http_server(settings.worker_metrics_port)
    # The pod name in Kubernetes; unique per process elsewhere.
    worker = f"{os.environ.get('HOSTNAME') or socket.gethostname()}:{os.getpid()}"

    async def run() -> None:
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGTERM, signal.SIGINT):
            try:
                loop.add_signal_handler(sig, stop.set)
            except NotImplementedError:  # Windows: Ctrl+C still raises KeyboardInterrupt
                pass
        await work(stop, worker)

    try:
        asyncio.run(run())
    finally:
        shutdown_tracing()


if __name__ == "__main__":
    main()
