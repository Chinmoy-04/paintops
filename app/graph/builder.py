"""Compile the PaintOps LangGraph StateGraph with an async checkpointer (Postgres or SQLite)."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.graph import END, START, StateGraph

from app.config import get_settings
from app.graph import nodes
from app.graph.routing import (
    approval_route,
    classify_route,
    critique_route,
    dispatch_specialists,
    label_route,
    route_from_state,
)
from app.graph.specialists import SPECS, remote
from app.graph.specialists.base import SpecialistInput
from app.graph.state import PaintOpsState
from app.memory.store import open_store

logger = logging.getLogger(__name__)

_compiled = None


SPECIALIST_NODES = [f"{name}_agent" for name in SPECS]


def build_graph(checkpointer: Any | None = None, store: Any | None = None):
    """Build the multi-agent investigation graph, compiled with an optional checkpointer
    and an optional Store (long-term memory; without one, nothing is recalled or written).

    intake -> classify_defect -> [label_image] -> triage -> recall_memory -> plan_investigation =Send=> specialists (parallel)
        -> synthesise -> critique =Send=> specialists (once) | route_decision
        -> record_observation | draft_ticket
        -> human_review -> create_ticket | record_rejection | draft_ticket (revise)
        -> notify
    """
    graph = StateGraph(PaintOpsState)

    graph.add_node("intake", nodes.intake)
    graph.add_node("classify_defect", nodes.classify_defect)
    graph.add_node("label_image", nodes.label_image)
    graph.add_node("record_no_defect", nodes.record_no_defect)
    graph.add_node("triage", nodes.triage)
    graph.add_node("recall_memory", nodes.recall_memory)
    graph.add_node("plan_investigation", nodes.plan_investigation)
    for name in SPECS:
        node: Any = nodes.make_specialist_node(name)
        if name == "equipment" and get_settings().equipment_mode == "a2a":
            # Phase 7A: same node name, so routing, streaming and the UI are unchanged.
            node = nodes.make_remote_specialist_node(name, remote.investigate_equipment)
        graph.add_node(f"{name}_agent", node, input_schema=SpecialistInput)
    graph.add_node("synthesise", nodes.synthesise)
    graph.add_node("critique", nodes.critique)
    graph.add_node("route_decision", nodes.route_decision)
    graph.add_node("draft_ticket", nodes.draft_ticket)
    graph.add_node("human_review", nodes.human_review)
    graph.add_node("create_ticket", nodes.create_ticket)
    graph.add_node("record_rejection", nodes.record_rejection)
    graph.add_node("notify", nodes.notify)
    graph.add_node("record_observation", nodes.record_observation)
    graph.add_node("record_invalid", nodes.record_invalid)

    graph.add_edge(START, "intake")
    # Phase 11: images are classified before intake's validation result is used.
    graph.add_edge("intake", "classify_defect")
    graph.add_conditional_edges(
        "classify_defect",
        classify_route,
        {"valid": "triage", "invalid": "record_invalid", "needs_label": "label_image", "no_defect": "record_no_defect"},
    )
    graph.add_conditional_edges("label_image", label_route, {"valid": "triage", "no_defect": "record_no_defect"})
    graph.add_edge("triage", "recall_memory")
    graph.add_edge("recall_memory", "plan_investigation")
    # Fan out: dispatch_specialists returns one Send per planned specialist.
    graph.add_conditional_edges("plan_investigation", dispatch_specialists, SPECIALIST_NODES)
    # Fan in: synthesise runs once, after every dispatched specialist has finished.
    for node in SPECIALIST_NODES:
        graph.add_edge(node, "synthesise")
    graph.add_edge("synthesise", "critique")
    # The critic sends named specialists back once (Send), or lets the analysis through.
    graph.add_conditional_edges("critique", critique_route, [*SPECIALIST_NODES, "route_decision"])
    graph.add_conditional_edges(
        "route_decision",
        route_from_state,
        {"monitor": "record_observation", "action_required": "draft_ticket"},
    )
    graph.add_edge("draft_ticket", "human_review")
    graph.add_conditional_edges(
        "human_review",
        approval_route,
        {
            "approved": "create_ticket",
            "rejected": "record_rejection",
            "revise": "draft_ticket",
            "revise_refused": "human_review",
        },
    )
    graph.add_edge("create_ticket", "notify")
    graph.add_edge("record_rejection", "notify")
    graph.add_edge("notify", END)
    graph.add_edge("record_observation", END)
    graph.add_edge("record_invalid", END)
    graph.add_edge("record_no_defect", END)

    return graph.compile(checkpointer=checkpointer, store=store)


def postgres_conninfo(database_url: str) -> str | None:
    """The libpq connection string for a Postgres DATABASE_URL, or None for SQLite.

    SQLAlchemy URLs name the driver (`postgresql+psycopg://`); psycopg wants plain
    `postgresql://`.
    """
    scheme, sep, rest = database_url.partition("://")
    if sep and scheme.split("+", 1)[0] in ("postgresql", "postgres"):
        return f"postgresql://{rest}"
    return None


@asynccontextmanager
async def _open_checkpointer() -> AsyncIterator[Any]:
    """Postgres saver when DATABASE_URL is Postgres (same database), else SQLite file."""
    settings = get_settings()
    conninfo = postgres_conninfo(settings.database_url)
    if conninfo:
        from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
        from psycopg.rows import dict_row
        from psycopg_pool import AsyncConnectionPool

        # A pool, not one connection: several runs write checkpoints at the same time.
        # These connection settings are the ones the saver requires.
        async with AsyncConnectionPool(
            conninfo,
            kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
            check=AsyncConnectionPool.check_connection,  # replaces one the server has dropped
            open=False,
        ) as pool:
            checkpointer = AsyncPostgresSaver(pool)
            await checkpointer.setup()  # creates/migrates the checkpoint tables
            yield checkpointer
        return
    path = Path(settings.checkpoint_db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    async with AsyncSqliteSaver.from_conn_string(str(path)) as checkpointer:
        yield checkpointer


@asynccontextmanager
async def open_graph() -> AsyncIterator[Any]:
    """Open the async checkpointer, compile the graph, and close both on exit.

    The checkpointer's connections belong to the running event loop, so it is opened
    inside the FastAPI lifespan (or a script's asyncio.run), never at import time.
    """
    global _compiled
    async with _open_checkpointer() as checkpointer, open_store(postgres_conninfo(get_settings().database_url)) as store:
        _compiled = build_graph(checkpointer=checkpointer, store=store)
        logger.info(
            "Compiled PaintOps graph with %s checkpointer and %s",
            type(checkpointer).__name__,
            type(store).__name__,
        )
        try:
            yield _compiled
        finally:
            _compiled = None


def get_compiled_graph():
    """Return the graph opened by `open_graph()`. Raises if it is not open."""
    if _compiled is None:
        raise RuntimeError("The graph is not open; it is opened by open_graph() in the app lifespan.")
    return _compiled


def reset_compiled_graph() -> None:
    """Forget the open graph (tests / reset script). `open_graph()` closes the connection."""
    global _compiled
    _compiled = None
