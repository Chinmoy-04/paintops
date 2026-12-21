"""FastAPI application entrypoint."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from prometheus_client import REGISTRY
from prometheus_client.exposition import choose_encoder
from sqlalchemy import text

from app import __version__
from app.api import decisions, events, investigations, memory, models, notifications, observability, plant, rag, vision
from app.api.security import refuse_public_writes
from app.config import DEFAULT_API_KEY, get_settings
from app.database.session import get_session_factory, init_db
from app.graph.builder import open_graph
from app.observability.logs import setup_logging
from app.observability.metrics import RUNS_IN_PROGRESS, register_plant_collector
from app.observability.tracing import init_tracing, shutdown_tracing
from app.services.run_manager import RunManager, set_run_manager

setup_logging(get_settings().log_level)
logger = logging.getLogger("paintops")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    init_db()
    register_plant_collector(get_session_factory)
    tracing = init_tracing(settings)
    if settings.paintops_api_key == DEFAULT_API_KEY:
        logger.warning("PAINTOPS_API_KEY is the built-in development default; set your own in .env.")
    # The async checkpointer's connection lives exactly as long as the app.
    async with open_graph():
        manager = RunManager()
        set_run_manager(manager)
        if manager.queued:
            # Phase 13: workers run the graphs (and count their runs); follow their steps.
            manager.start_follower()
        else:
            RUNS_IN_PROGRESS.set_function(lambda: manager.active_count)
        logger.info(
            "PaintOps API started (demo_mode=%s, version=%s, tracing=%s, runs=%s)",
            settings.demo_mode,
            __version__,
            tracing,
            settings.run_executor,
        )
        try:
            yield
        finally:
            await manager.shutdown()
            set_run_manager(None)
            shutdown_tracing()


app = FastAPI(
    title="PaintOps API",
    description=(
        "SYNTHETIC decision-support demo for automotive paint quality deviation "
        "investigation. Not for production industrial decisions."
    ),
    version=__version__,
    lifespan=lifespan,
    dependencies=[Depends(refuse_public_writes)],
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-PaintOps-Key", "Last-Event-ID"],
)

app.include_router(events.router)
app.include_router(investigations.router)
app.include_router(decisions.router)
app.include_router(plant.router)
app.include_router(notifications.router)
app.include_router(observability.router)
app.include_router(rag.router)
app.include_router(memory.router)
app.include_router(vision.router)
app.include_router(models.router)


@app.get("/health")
def health() -> JSONResponse:
    """Liveness for Compose and n8n. 503 when the database does not answer."""
    settings = get_settings()
    database = "ok"
    try:
        session = get_session_factory()()
        try:
            session.execute(text("SELECT 1"))
        finally:
            session.close()
    except Exception as exc:  # noqa: BLE001
        logger.error("health: database check failed: %s", exc)
        database = "unreachable"
    body = {
        "status": "ok" if database == "ok" else "degraded",
        "database": database,
        "demo_mode": settings.demo_mode,
        "read_only": settings.public_read_only,
        "version": __version__,
        "notice": "Synthetic decision-support demo only.",
    }
    return JSONResponse(body, status_code=200 if database == "ok" else 503)


@app.get("/metrics", include_in_schema=False)
def metrics(request: Request) -> Response:
    """Prometheus scrape endpoint. Prometheus asks for OpenMetrics, which carries exemplars."""
    encoder, content_type = choose_encoder(request.headers.get("accept", ""))
    return Response(encoder(REGISTRY), media_type=content_type)
