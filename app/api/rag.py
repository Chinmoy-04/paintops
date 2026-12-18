"""Retrieval inspector and knowledge-graph explorer endpoints (Phase 9). Read-only.

    GET /api/rag/search            one search with every stage: rewritten query, BM25 and
                                   vector candidates, fused, reranked, results, citation check
    GET /api/kg/entities           find entities by id or label
    GET /api/kg/entities/{id}      an entity's neighbourhood and the documents linked to it
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database.models import Booth, Investigation
from app.database.session import get_session
from app.rag import graph as kg
from app.rag.citations import check_citations
from app.rag.pipeline import RetrievalConfig, search
from app.schemas.event import DEFECT_TYPES

router = APIRouter(prefix="/api", tags=["retrieval"])


def _investigation_context(session: Session, investigation_id: str) -> dict[str, Any]:
    """The event and what the process agent actually searched and cited."""
    inv = session.get(Investigation, investigation_id)
    if inv is None:
        raise HTTPException(404, "Investigation not found")
    event = inv.event
    queries = [
        str((call.get("args") or {}).get("query", ""))
        for f in inv.findings_json or []
        for call in f.get("tool_calls") or []
        if call.get("name") == "search_sops"
    ]
    return {
        "investigation_id": investigation_id,
        "event_id": event.event_id,
        "defect": event.defect_type,
        "booth_id": event.booth_id,
        "telemetry": event.telemetry_json or {},
        "agent_query": queries[-1] if queries else None,
        "cited": inv.sop_references_json or [],
    }


@router.get("/rag/search")
def rag_search(
    q: str = Query("", max_length=500),
    defect: str | None = Query(None),
    booth_id: str | None = Query(None),
    investigation_id: str | None = Query(None, description="Use this investigation's event as context"),
    top_k: int = Query(5, ge=1, le=10),
    vector: bool = True,
    bm25: bool = True,
    rewrite: bool = True,
    filters: bool = True,
    rerank: bool = True,
    parent: bool = True,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    context: dict[str, Any] = {}
    telemetry = None
    if investigation_id:
        context = _investigation_context(session, investigation_id)
        defect, booth_id, telemetry = context["defect"], context["booth_id"], context["telemetry"]
        q = q or context["agent_query"] or ""
    if defect is not None and defect not in DEFECT_TYPES:
        raise HTTPException(422, f"Unknown defect type {defect!r}")
    booth = session.get(Booth, booth_id) if booth_id else None
    if booth_id and booth is None:
        raise HTTPException(404, f"Unknown booth {booth_id!r}")
    if not (q.strip() or defect):
        raise HTTPException(422, "Give a query, a defect type or an investigation")
    config = RetrievalConfig(vector=vector, bm25=bm25, rewrite=rewrite, filters=filters, rerank=rerank, parent=parent)
    result = search(
        q,
        defect=defect,
        booth_type=booth.booth_type if booth else None,
        telemetry=telemetry,
        top_k=top_k,
        config=config,
    )
    kept, flags = check_citations(result.trace["results"], defect)
    return {
        **result.trace,
        "defect": defect,
        "booth_id": booth_id,
        "booth_type": booth.booth_type if booth else None,
        "citation_check": {"kept": [r["doc_id"] for r in kept], "flags": flags},
        "investigation": context or None,
    }



@router.get("/kg/entities")
def kg_entities(
    q: str = Query("", max_length=100),
    kind: str | None = Query(None),
    limit: int = Query(50, ge=1, le=500),
    session: Session = Depends(get_session),
) -> list[dict[str, Any]]:
    return kg.search_entities(session, q, kind=kind, limit=limit)


@router.get("/kg/entities/{entity_id}")
def kg_entity(
    entity_id: str,
    hops: int = Query(1, ge=1, le=2),
    defect: str | None = Query(None),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if defect is not None and defect not in DEFECT_TYPES:
        raise HTTPException(422, f"Unknown defect type {defect!r}")
    lookup = kg.graph_lookup(session, entity_id, defect=defect)
    if not lookup["found"]:
        raise HTTPException(404, "Entity not found")
    near = kg.neighbourhood(session, entity_id, hops=hops)
    return {
        "entity": lookup["entity"],
        "related_documents": lookup["related_documents"],
        "entities": near["entities"],
        "edges": near["relations"],
    }
