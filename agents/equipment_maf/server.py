"""A2A server for the MAF equipment agent (a2a-sdk 1.x + agent-framework-a2a).

    GET  /.well-known/agent-card.json   the agent card
    POST /                              A2A JSON-RPC (SendMessage)
    GET  /health                        liveness for Compose

Tracing (Phase 8): with LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY and LANGFUSE_BASE_URL set,
Microsoft Agent Framework's own OpenTelemetry spans (invoke_agent, chat, execute_tool)
go to Langfuse over OTLP/HTTP. A request's W3C `traceparent` header makes them children
of the caller's span, so they appear inside the PaintOps investigation's trace.

What goes over the wire:
  request   one user message: a text brief (the event as JSON plus a `booth_id:` line)
            and, in the request metadata, {"agent_framework": {"function_invocation_kwargs":
            {"as_of": "<event time>"}}}, which the executor hands to the tools.
  response  a task. Its `tool_log` artifacts hold one part per entry, JSON text with
            media type application/json:
              {"kind": "tool_call",   "call_id", "name", "args"}
              {"kind": "tool_result", "call_id", "result", "error"}
            Not `data` parts: those are protobuf Values, which store every number as a
            double, so 7 would arrive as 7.0 and the finding's wording would change.
            The agent's closing text is not used by PaintOps: PaintOps builds the
            finding itself from the tool results.

    python -m agents.equipment_maf.server      # port 8010 (EQUIPMENT_AGENT_PORT)
"""

from __future__ import annotations

import base64
import json
import logging
import os
from typing import Any

import uvicorn
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part
from agent_framework import AgentResponseUpdate, Message
from agent_framework.a2a import A2AExecutor
from opentelemetry import context, propagate, trace
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from agents.equipment_maf.agent import build_agent

logger = logging.getLogger("equipment_maf")

PORT = int(os.environ.get("EQUIPMENT_AGENT_PORT", "8010"))
# The URL other containers use to reach this agent; it goes in the card.
PUBLIC_URL = os.environ.get("EQUIPMENT_AGENT_PUBLIC_URL", f"http://localhost:{PORT}/")


def agent_card(url: str = PUBLIC_URL) -> AgentCard:
    return AgentCard(
        name="PaintOps equipment specialist (Microsoft Agent Framework)",
        description=(
            "Checks a paint booth's maintenance history and defect mix for a SYNTHETIC inspection "
            "event and returns its tool log. It does not judge: PaintOps writes the finding."
        ),
        version="1.0.0",
        default_input_modes=["text"],
        default_output_modes=["application/json"],
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[AgentInterface(url=url, protocol_binding="JSONRPC", protocol_version="1.0")],
        skills=[
            AgentSkill(
                id="equipment_check",
                name="Equipment check",
                description="Maintenance history and booth defect mix, as of the event's time.",
                tags=["paint", "equipment", "maintenance"],
            )
        ],
    )


def _jsonish(value: Any) -> Any:
    """Tool results reach the executor as JSON text; send them as JSON values."""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


LOG_MEDIA_TYPE = "application/json"


def _entry(payload: dict[str, Any]) -> Part:
    return Part(text=json.dumps(payload, default=str), media_type=LOG_MEDIA_TYPE)


class ToolLogExecutor(A2AExecutor):
    """A2AExecutor that also reports the agent's tool calls and results.

    The stock executor only forwards text, data and uri contents and skips
    function_call / function_result; `handle_events` is its documented extension point.
    """

    async def handle_events(
        self,
        item: Message | AgentResponseUpdate,
        updater: TaskUpdater,
        streamed_artifact_ids: set[str] | None = None,
        default_artifact_id: str | None = None,
    ) -> None:
        parts: list[Part] = []
        for content in getattr(item, "contents", []) or []:
            if content.type == "function_call":
                args = content.arguments
                if isinstance(args, str):
                    args = _jsonish(args) if args else {}
                parts.append(_entry({"kind": "tool_call", "call_id": content.call_id, "name": content.name, "args": args}))
            elif content.type == "function_result":
                parts.append(
                    _entry(
                        {
                            "kind": "tool_result",
                            "call_id": content.call_id,
                            "result": _jsonish(content.result),
                            "error": content.exception,
                        }
                    )
                )
        if parts:
            await updater.add_artifact(parts, name="tool_log")
        await super().handle_events(item, updater, streamed_artifact_ids, default_artifact_id)


def setup_tracing() -> bool:
    """Export this process's OpenTelemetry spans to Langfuse, if its keys are set."""
    public_key, secret_key = os.environ.get("LANGFUSE_PUBLIC_KEY"), os.environ.get("LANGFUSE_SECRET_KEY")
    base_url = os.environ.get("LANGFUSE_BASE_URL")
    if not (public_key and secret_key and base_url):
        return False
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    auth = base64.b64encode(f"{public_key}:{secret_key}".encode()).decode()
    exporter = OTLPSpanExporter(
        endpoint=f"{base_url.rstrip('/')}/api/public/otel/v1/traces", headers={"Authorization": f"Basic {auth}"}
    )
    provider = TracerProvider(resource=Resource.create({"service.name": "paintops-equipment-agent"}))
    provider.add_span_processor(BatchSpanProcessor(exporter))
    trace.set_tracer_provider(provider)
    logger.info("tracing to Langfuse at %s", base_url)
    return True


class TraceContextMiddleware:
    """Make the caller's span (W3C `traceparent` header) the parent of this request's spans."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        carrier = {k.decode("latin-1"): v.decode("latin-1") for k, v in scope.get("headers") or []}
        token = context.attach(propagate.extract(carrier))
        try:
            await self.app(scope, receive, send)
        finally:
            context.detach(token)


def build_app(url: str = PUBLIC_URL) -> Starlette:
    card = agent_card(url)
    handler = DefaultRequestHandler(
        # Only `as_of` may come from the caller, and only into the tools.
        agent_executor=ToolLogExecutor(build_agent(), accepted_function_invocation_kwargs=["as_of"]),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )

    async def health(_: Request) -> JSONResponse:
        return JSONResponse({"status": "ok"})

    return Starlette(
        routes=[*create_agent_card_routes(card), *create_jsonrpc_routes(handler, "/"), Route("/health", health)],
        middleware=[Middleware(TraceContextMiddleware)],
    )


if __name__ == "__main__":
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))
    setup_tracing()
    uvicorn.run(build_app(), host="0.0.0.0", port=PORT)
