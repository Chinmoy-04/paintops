"""Phase 10: read the long-term memory (similar past cases, per-booth known issues)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query

from app.graph.builder import get_compiled_graph
from app.memory.cases import CASES, known_issues_ns

router = APIRouter(prefix="/api/memory", tags=["memory"])


def _store() -> Any:
    return get_compiled_graph().store


@router.get("/cases")
async def search_cases(
    q: str | None = Query(default=None, description="Search by meaning; without it, newest first"),
    limit: int = Query(default=20, ge=1, le=100),
) -> list[dict[str, Any]]:
    store = _store()
    if store is None:
        return []
    hits = await store.asearch(CASES, query=q, limit=limit)
    items = [{"key": h.key, "score": h.score, **h.value} for h in hits]
    if not q:
        items.sort(key=lambda i: i.get("recorded_at") or "", reverse=True)
    return items


@router.get("/known-issues/{booth_id}")
async def booth_known_issues(booth_id: str) -> list[dict[str, Any]]:
    store = _store()
    if store is None:
        return []
    return [item.value for item in await store.asearch(known_issues_ns(booth_id), limit=50)]
