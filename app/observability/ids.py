"""The ids that join a run's trace, metrics and logs, and the context that carries them."""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

# Set for the length of one graph run (RunManager._run). asyncio tasks and
# asyncio.to_thread copy context variables, so logs from worker threads see it too.
current_investigation: ContextVar[str | None] = ContextVar("current_investigation", default=None)


def trace_id_for(investigation_id: str) -> str:
    """The Langfuse/OpenTelemetry trace id (32 lowercase hex) of an investigation.

    An investigation id is a UUID, which is already 16 bytes: the trace id is that UUID
    without dashes, so either can be read off the other. Anything else (the evaluation's
    invalid events have no investigation) is hashed to 16 bytes instead.
    """
    try:
        return uuid.UUID(investigation_id).hex
    except ValueError:
        return hashlib.sha256(investigation_id.encode()).hexdigest()[:32]


@contextmanager
def bind_investigation(investigation_id: str | None) -> Iterator[None]:
    """Every log line written inside this block carries the investigation and trace id."""
    token = current_investigation.set(investigation_id)
    try:
        yield
    finally:
        current_investigation.reset(token)
