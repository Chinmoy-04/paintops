"""Langfuse tracing: one trace per investigation, spans per node, specialist, tool and model call.

The Langfuse LangChain callback turns LangGraph's callbacks into spans: every node and
subgraph node, every chat model call (as a *generation*, with tokens and latency) and
every tool call. Its trace id is the investigation's (`trace_id_for`), so the start run
and each resume after a review decision land in the same trace.

Off unless LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are set: tests and a plain local
`uvicorn` run need no Langfuse. Spans are sent in the background; a Langfuse outage
costs log lines, never a failed investigation.
"""

from __future__ import annotations

import logging
from typing import Any

from app.config import Settings, get_settings
from app.observability.ids import trace_id_for

logger = logging.getLogger(__name__)

_client: Any | None = None


def init_tracing(settings: Settings | None = None) -> bool:
    """Create the Langfuse client if keys are configured. Returns whether tracing is on."""
    global _client
    settings = settings or get_settings()
    if not (settings.langfuse_public_key and settings.langfuse_secret_key):
        return False
    if _client is None:
        from langfuse import Langfuse

        _client = Langfuse(
            public_key=settings.langfuse_public_key,
            secret_key=settings.langfuse_secret_key,
            base_url=settings.langfuse_base_url,
            environment=settings.langfuse_environment,
        )
        logger.info("Langfuse tracing on", extra={"langfuse_base_url": settings.langfuse_base_url})
    return True


def tracing_enabled() -> bool:
    return _client is not None


def get_langfuse() -> Any | None:
    return _client


def flush_tracing() -> None:
    if _client is not None:
        _client.flush()


def shutdown_tracing() -> None:
    """Send what is buffered and stop the exporter (API shutdown, end of a script)."""
    global _client
    if _client is not None:
        _client.shutdown()
        _client = None


def run_callbacks(investigation_id: str | None) -> list[Any]:
    """The Langfuse callback for one graph run, or nothing when tracing is off."""
    if _client is None or not investigation_id:
        return []
    from langfuse.langchain import CallbackHandler

    handler = CallbackHandler(
        public_key=get_settings().langfuse_public_key,
        trace_context={"trace_id": trace_id_for(investigation_id)},
    )
    # LangChain calls a synchronous handler from an async node in a worker thread, so the
    # span it makes current would never reach the node itself. Inline, it does: the A2A
    # node can then send that span as the remote agent's parent (`traceparent`).
    handler.run_inline = True
    return [handler]


def run_metadata(investigation_id: str | None, *, mode: str, tags: list[str] | None = None) -> dict[str, Any]:
    """Run metadata the Langfuse callback reads as trace attributes (and LangGraph ignores)."""
    if not investigation_id:
        return {}
    return {
        "investigation_id": investigation_id,
        "langfuse_session_id": investigation_id,
        "langfuse_trace_name": "investigation",
        "langfuse_tags": [f"run:{mode}", *(tags or [])],
    }


def trace_url(investigation_id: str) -> str | None:
    """Where a person opens this investigation's trace, or None when tracing is off."""
    settings = get_settings()
    if not (settings.langfuse_public_key and settings.langfuse_project_id):
        return None
    base = settings.langfuse_public_url.rstrip("/")
    return f"{base}/project/{settings.langfuse_project_id}/traces/{trace_id_for(investigation_id)}"
