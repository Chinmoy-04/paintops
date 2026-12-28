"""Open the LangGraph Store that holds PaintOps' long-term memory.

Postgres (`DATABASE_URL` is Postgres): `AsyncPostgresStore` in the same database. Its
semantic search needs the pgvector extension, so Compose and CI run the
`pgvector/pgvector` image (Postgres 17 + pgvector). SQLite (local runs, tests): an
`InMemoryStore`, so memory lasts as long as the process.

Both embed the memory's `text` field with the embedding model Phase 9 already loads
(`app/rag/index.py::embed_model`), so no second copy is loaded.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import Any

from langgraph.store.base import BaseStore
from langgraph.store.memory import InMemoryStore

from app.config import get_settings

EMBEDDING_DIMS = 384  # sentence-transformers/all-MiniLM-L6-v2


def embed_texts(texts: Sequence[str]) -> list[list[float]]:
    from app.rag.index import embed_model

    return embed_model(get_settings().embedding_model).get_text_embedding_batch(list(texts))


def index_config() -> dict[str, Any]:
    """What the store embeds: the `text` field of each item."""
    return {"dims": EMBEDDING_DIMS, "embed": embed_texts, "fields": ["text"]}


def memory_store() -> InMemoryStore:
    """A store in this process only (tests, the evaluation, SQLite runs)."""
    return InMemoryStore(index=index_config())  # type: ignore[arg-type]


@asynccontextmanager
async def open_store(conninfo: str | None) -> AsyncIterator[BaseStore]:
    """Postgres store for a Postgres conninfo, else an in-memory store."""
    if not conninfo:
        yield memory_store()
        return
    from langgraph.store.postgres.aio import AsyncPostgresStore
    from psycopg.rows import dict_row
    from psycopg_pool import AsyncConnectionPool

    async with AsyncConnectionPool(
        conninfo,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
        check=AsyncConnectionPool.check_connection,  # replaces one the server has dropped
        open=False,
    ) as pool:
        store = AsyncPostgresStore(pool, index=index_config())  # type: ignore[arg-type]
        await store.setup()  # creates the store tables and, once, the vector extension
        yield store
