"""The retrieval pipeline: rewrite → filter → BM25 + vectors → fuse → rerank → expand.

Every technique can be switched off (`RetrievalConfig`), which is how the evaluation
measures what each one adds and how the retrieval inspector shows each stage.
"""

from __future__ import annotations

import logging
from dataclasses import asdict, dataclass, field
from typing import Any

from app.config import get_settings
from app.rag.bm25 import index_for
from app.rag.corpus import Chunk, Corpus, load_corpus
from app.rag.query import rewrite_query
from app.rag.rerank import rerank_scores

logger = logging.getLogger(__name__)

RRF_K = 60
RERANK_POOL = 12  # fused candidates the cross-encoder reads


@dataclass(frozen=True)
class RetrievalConfig:
    vector: bool = True
    bm25: bool = True  # hybrid when vector is on too
    rewrite: bool = True
    filters: bool = True
    rerank: bool = True
    parent: bool = True


FULL = RetrievalConfig()
# What Phases 1-8 did: vector search on the raw query, nothing else.
BASELINE = RetrievalConfig(bm25=False, rewrite=False, filters=False, rerank=False, parent=False)


@dataclass
class SearchResult:
    results: list[dict[str, Any]]
    trace: dict[str, Any] = field(default_factory=dict)


def rrf(*ranked: list[str], k: int = RRF_K) -> list[tuple[str, float]]:
    """Reciprocal rank fusion: each list gives 1/(k + rank); only ranks count, not scores."""
    fused: dict[str, float] = {}
    for ids in ranked:
        for rank, cid in enumerate(ids, start=1):
            fused[cid] = fused.get(cid, 0.0) + 1.0 / (k + rank)
    return sorted(fused.items(), key=lambda kv: -kv[1])


def _row(corpus: Corpus, chunk: Chunk, score: float | None) -> dict[str, Any]:
    doc = corpus.docs[chunk.doc_id]
    return {
        "doc_id": doc.doc_id,
        "title": doc.title,
        "doc_type": doc.doc_type,
        "chunk_id": chunk.chunk_id,
        "score": None if score is None else round(score, 4),
        "text": chunk.text,
    }


def search(
    query: str,
    *,
    defect: str | None = None,
    booth_type: str | None = None,
    telemetry: dict[str, Any] | None = None,
    doc_ids: set[str] | None = None,
    top_k: int | None = None,
    config: RetrievalConfig = FULL,
) -> SearchResult:
    """Return the top_k documents (best chunk each) for a query, plus a trace of each stage.

    Each result: doc_id, title, doc_type, chunk_id, parent_id, score, quote (the matched
    chunk, what a citation points at) and text (the parent section when `parent` is on,
    otherwise the chunk). One result per document: two chunks of one SOP are one citation.
    """
    from app.rag.index import vector_search

    settings = get_settings()
    k = top_k or settings.sop_top_k
    pool = settings.sop_candidates
    corpus = load_corpus()
    by_id = {c.chunk_id: c for c in corpus.chunks}

    searched = rewrite_query(query, defect=defect, telemetry=telemetry) if config.rewrite else query
    use_defect = defect if config.filters else None
    use_booth = booth_type if config.filters else None
    allowed = [
        c for c in corpus.chunks
        if corpus.docs[c.doc_id].addresses(use_defect)
        and corpus.docs[c.doc_id].fits_booth(use_booth)
        and (doc_ids is None or c.doc_id in doc_ids)
    ]
    allowed_ids = {c.chunk_id for c in allowed}
    trace: dict[str, Any] = {
        "query": query,
        "searched_query": searched,
        "config": asdict(config),
        "filters": {"defect": use_defect, "booth_type": use_booth, "doc_ids": sorted(doc_ids) if doc_ids else None},
        "candidates_after_filters": len(allowed),
    }

    bm25_ids: list[str] = []
    if config.bm25 or not config.vector:
        bm25 = index_for(tuple(c.index_text for c in corpus.chunks))
        scores = bm25.scores(searched)
        ranked = sorted((i for i, c in enumerate(corpus.chunks) if c.chunk_id in allowed_ids), key=lambda i: -scores[i])
        ranked = [i for i in ranked if scores[i] > 0][:pool]
        bm25_ids = [corpus.chunks[i].chunk_id for i in ranked]
        trace["bm25"] = [_row(corpus, corpus.chunks[i], scores[i]) for i in ranked]

    vector_ids: list[str] = []
    if config.vector:
        try:
            hits = vector_search(searched, n=pool, defect=use_defect, booth_type=use_booth, doc_ids=doc_ids)
            hits = [(cid, s) for cid, s in hits if cid in allowed_ids]
            vector_ids = [cid for cid, _ in hits]
            trace["vector"] = [_row(corpus, by_id[cid], s) for cid, s in hits]
        except Exception as exc:  # noqa: BLE001 — BM25 still answers
            logger.warning("Vector search failed; using BM25 only: %s", exc)
            trace["vector_error"] = str(exc)

    if bm25_ids and vector_ids:
        fused = rrf(bm25_ids, vector_ids)
    elif vector_ids:
        fused = [(cid, s["score"]) for cid, s in zip(vector_ids, trace["vector"])]
    else:
        fused = [(cid, s["score"]) for cid, s in zip(bm25_ids, trace.get("bm25", []))]
    trace["fused"] = [_row(corpus, by_id[cid], s) for cid, s in fused[:pool]]

    ordered = fused
    if config.rerank and fused:
        head = fused[:RERANK_POOL]
        scores = rerank_scores(searched, [by_id[cid].index_text for cid, _ in head])
        if scores is not None:
            ordered = sorted(zip((cid for cid, _ in head), scores), key=lambda kv: -kv[1])
            trace["reranked"] = [_row(corpus, by_id[cid], s) for cid, s in ordered]
        else:
            trace["rerank_error"] = "reranker unavailable"

    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for cid, score in ordered:
        chunk = by_id[cid]
        if chunk.doc_id in seen:
            continue
        seen.add(chunk.doc_id)
        row = _row(corpus, chunk, score)
        row["parent_id"] = chunk.parent_id
        row["quote"] = chunk.text
        if config.parent:
            section = corpus.section(chunk.parent_id)
            row["text"] = f"{section.heading}\n{section.text}"
        results.append(row)
        if len(results) == k:
            break
    trace["results"] = results
    return SearchResult(results=results, trace=trace)
