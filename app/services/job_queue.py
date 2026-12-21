"""Phase 13: a job queue in Postgres for graph runs (RUN_EXECUTOR=queue).

The API pods insert a `run_jobs` row per run; worker pods (`python -m app.worker`) take
them. Postgres is the only thing both sides share, so the queue lives there too: no
broker to deploy. Taking a job is one transaction:

    SELECT ... WHERE status = 'queued' ORDER BY job_id LIMIT 1 FOR UPDATE SKIP LOCKED
    UPDATE ... SET status = 'running'

`SKIP LOCKED` lets each worker pass over a row another worker has just locked, so two
workers never run the same job and none waits for another. (SQLite, used by the tests,
has no row locks: SQLAlchemy leaves the clause out, which is fine for one process.)

Steps reach the API the same way: the worker stores them in `investigation_steps` as
before, and each API pod reads the new rows (`steps_after`) to feed its SSE streams.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select

from app.database.models import InvestigationStep, RunJob
from app.database.session import get_session_factory

ACTIVE = ("queued", "running")


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def enqueue(investigation_id: str, thread_id: str, mode: str, payload: dict[str, Any] | None) -> int:
    session = get_session_factory()()
    try:
        job = RunJob(investigation_id=investigation_id, thread_id=thread_id, mode=mode, payload_json=payload)
        session.add(job)
        session.commit()
        return job.job_id
    finally:
        session.close()


def claim(worker: str) -> RunJob | None:
    """Take the oldest queued job for `worker`, or None when there is none."""
    session = get_session_factory()()
    try:
        job = session.scalars(
            select(RunJob)
            .where(RunJob.status == "queued")
            .order_by(RunJob.job_id)
            .limit(1)
            .with_for_update(skip_locked=True)
        ).first()
        if job is None:
            session.rollback()
            return None
        job.status, job.worker, job.started_at = "running", worker, _now()
        session.commit()
        return job
    finally:
        session.close()


def finish(job_id: int, result: str) -> None:
    session = get_session_factory()()
    try:
        job = session.get(RunJob, job_id)
        if job is not None:
            job.status, job.result, job.finished_at = "done", result, _now()
            session.commit()
    finally:
        session.close()


def requeue_running(worker: str) -> int:
    """Put this worker's unfinished jobs back in the queue (it is shutting down).

    The run already wrote checkpoints, so the next worker must not start it again from its
    input: it continues the thread from the last checkpoint (mode "continue", input None),
    the way a fork runs. The step that was cut off runs again."""
    session = get_session_factory()()
    try:
        jobs = session.scalars(select(RunJob).where(RunJob.worker == worker, RunJob.status == "running")).all()
        for job in jobs:
            job.status, job.worker, job.started_at = "queued", None, None
            job.mode, job.payload_json = "continue", None
        session.commit()
        return len(jobs)
    finally:
        session.close()


def job_state(job_id: int) -> tuple[str, str | None]:
    """(status, result) of a job."""
    session = get_session_factory()()
    try:
        job = session.get(RunJob, job_id)
        return (job.status, job.result) if job else ("done", "unknown")
    finally:
        session.close()


def has_active_job(investigation_id: str) -> bool:
    session = get_session_factory()()
    try:
        return (
            session.scalar(
                select(RunJob.job_id)
                .where(RunJob.investigation_id == investigation_id, RunJob.status.in_(ACTIVE))
                .limit(1)
            )
            is not None
        )
    finally:
        session.close()


def active_investigations() -> set[str]:
    """Investigations with a queued or running job, across every worker."""
    session = get_session_factory()()
    try:
        return set(session.scalars(select(RunJob.investigation_id).where(RunJob.status.in_(ACTIVE))).all())
    finally:
        session.close()


def last_step_id() -> int:
    session = get_session_factory()()
    try:
        return session.scalar(select(func.max(InvestigationStep.step_id))) or 0
    finally:
        session.close()


def steps_after(step_id: int, limit: int = 500) -> list[InvestigationStep]:
    """Steps stored after `step_id`, oldest first (any investigation, any worker)."""
    session = get_session_factory()()
    try:
        return list(
            session.scalars(
                select(InvestigationStep)
                .where(InvestigationStep.step_id > step_id)
                .order_by(InvestigationStep.step_id)
                .limit(limit)
            ).all()
        )
    finally:
        session.close()
