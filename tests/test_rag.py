"""Phase 9 retrieval: corpus, BM25, pipeline stages, citation check, knowledge graph."""

from __future__ import annotations

import pytest

from app.database.seed import seed_plant
from app.database.session import get_session_factory
from app.rag import graph as kg
from app.rag.bm25 import BM25, tokenize
from app.rag.citations import check_citations
from app.rag.corpus import load_corpus
from app.rag.index import build_sop_index, chroma_where, retrieve_sops
from app.rag.pipeline import BASELINE, FULL, RetrievalConfig, rrf, search
from app.rag.query import rewrite_query
from app.tools.sop_search import search_sops


@pytest.fixture(scope="module", autouse=True)
def _index() -> None:
    build_sop_index()


def test_corpus_has_about_forty_documents_with_metadata() -> None:
    corpus = load_corpus()
    assert len(corpus.docs) == 41
    kinds = {d.doc_type for d in corpus.docs.values()}
    assert kinds == {"procedure", "troubleshooting", "incident"}
    sop = corpus.docs["SOP-PAINT-002"]
    assert sop.defects == ("orange_peel",) and "booth_hvac" in sop.equipment
    inc = corpus.docs["INC-PAINT-002"]
    assert inc.booths == ("BOOTH-08",) and inc.materials == ("BC-SILVER-455",)
    # Every chunk belongs to a section of its document (parent-document expansion).
    squash = lambda t: " ".join(t.split())  # noqa: E731
    for chunk in corpus.chunks:
        assert squash(chunk.text) in squash(corpus.section(chunk.parent_id).text)


def test_build_index_reports_corpus_and_skips_when_current() -> None:
    meta = build_sop_index()
    assert meta["documents"] == 41 and meta["chunks"] > 200
    assert meta["vector_index"] is True and meta["rebuilt"] is False


def test_bm25_finds_exact_codes_and_ignores_stopwords() -> None:
    assert tokenize("The SOP-PAINT-016 craters") == ["sop-paint-016", "sop", "paint", "016", "crater"]
    bm = BM25(["check hanger tool DAG-2", "a wheel that wobbles", "a brake that squeals"])
    scores = bm.scores("DAG-2")
    assert scores[0] > 0 and scores[1] == scores[2] == 0


def test_rrf_uses_ranks_only() -> None:
    fused = dict(rrf(["a", "b", "c"], ["b", "c", "a"]))
    assert max(fused, key=fused.get) == "b"


def test_query_rewrite_uses_event_context() -> None:
    q = rewrite_query(
        "synthetic paint inspection",
        defect="orange_peel",
        telemetry={"humidity_pct": 71.0, "airflow_m_s": 1.7, "booth_temperature_c": 24.0},
    )
    assert q.startswith("orange peel") and "booth" not in q
    assert "high humidity" in q and "low airflow" in q and "cold booth" not in q
    assert q.endswith("synthetic paint inspection")


def test_metadata_filter_and_chroma_where() -> None:
    assert chroma_where(None, None) is None
    where = chroma_where("fisheye_craters", "base")
    assert where == {
        "$and": [
            {"$or": [{"defect_fisheye_craters": True}, {"defect_all": True}]},
            {"$or": [{"booth_base": True}, {"booth_all": True}]},
        ]
    }
    res = search("anything about paint", defect="color_mismatch", top_k=10)
    docs = load_corpus().docs
    assert res.results and all(docs[r["doc_id"]].addresses("color_mismatch") for r in res.results)


def test_generic_query_finds_the_defect_documents_only_with_the_pipeline() -> None:
    """The Phase 7 real-model failure: a generic query. The event context fixes it."""
    kwargs = {"defect": "fisheye_craters", "booth_type": "base"}
    baseline = {r["doc_id"] for r in search("synthetic paint inspection", **kwargs, config=BASELINE).results}
    full = search("synthetic paint inspection", **kwargs).results
    assert "SOP-PAINT-007" not in baseline
    assert {"SOP-PAINT-007", "TSG-PAINT-002"} & {r["doc_id"] for r in full}


def test_results_are_one_per_document_with_quote_and_parent_section() -> None:
    res = search("orange peel humidity nozzle", defect="orange_peel", top_k=5)
    ids = [r["doc_id"] for r in res.results]
    assert len(ids) == len(set(ids))
    for r in res.results:
        assert " ".join(r["quote"].split()) in " ".join(r["text"].split())
    for stage in ("bm25", "vector", "fused", "reranked", "results"):
        assert stage in res.trace
    chunk_only = search("orange peel humidity nozzle", defect="orange_peel", config=RetrievalConfig(parent=False))
    assert all(r["text"] == r["quote"] for r in chunk_only.results)


def test_search_sops_keeps_its_signature_and_result_shape() -> None:
    results = search_sops("orange_peel")
    assert results and len(results) == 3
    assert any(r["doc_id"] in {"SOP-PAINT-002", "TSG-PAINT-001", "INC-PAINT-001"} for r in results)
    for r in results:
        assert {"doc_id", "title", "chunk_id", "text", "score"} <= set(r)
    assert retrieve_sops("filter differential pressure", top_k=2)


def test_bm25_alone_when_vectors_are_off() -> None:
    res = search("DAG-2 exhaust filter 250 Pa", config=RetrievalConfig(vector=False, rerank=False))
    assert "vector" not in res.trace and res.results


def test_citation_check_keeps_supported_and_flags_the_rest() -> None:
    good = search("orange peel", defect="orange_peel", top_k=1).results[0]
    refs = [
        good,
        dict(good),  # the same document twice: one citation
        {"doc_id": "SOP-PAINT-099", "quote": "anything"},
        {"doc_id": "SOP-PAINT-009", "quote": "This sentence is not in the document."},
        {"doc_id": "SOP-PAINT-008", "quote": _chunk_of("SOP-PAINT-008")},
    ]
    kept, flags = check_citations(refs, "orange_peel", texts=["See SOP-PAINT-123 and SOP-PAINT-002."])
    assert [r["doc_id"] for r in kept] == [good["doc_id"]]
    reasons = {f["doc_id"]: f["reason"] for f in flags}
    assert reasons["SOP-PAINT-099"].startswith("document does not exist")
    assert reasons["SOP-PAINT-009"].startswith("supporting text not found")
    assert reasons["SOP-PAINT-008"] == "document does not address orange_peel"
    assert reasons["SOP-PAINT-123"] == "named in a finding but does not exist"
    assert "SOP-PAINT-002" not in reasons


def _chunk_of(doc_id: str) -> str:
    return next(c.text for c in load_corpus().chunks if c.doc_id == doc_id and len(c.text) > 40)


def _seeded() -> None:
    session = get_session_factory()()
    try:
        seed_plant(session)
        session.commit()
    finally:
        session.close()


def test_knowledge_graph_relations() -> None:
    _seeded()
    with get_session_factory()() as session:
        n = kg.neighbourhood(session, "BOOTH-05", hops=1)
        rels = {(r["source"], r["relation"], r["target"]) for r in n["relations"]}
        assert ("BOOTH-05", "on_line", "PAINT-LINE-02") in rels
        assert ("BOOTH-05", "has", "BOOTH-05:spray_nozzle") in rels
        assert ("BC-SILVER-455-L02-B", "used_in", "BOOTH-05") in rels
        assert ("INC-PAINT-007", "involved", "BOOTH-05") in rels
        defect = kg.neighbourhood(session, "defect:fisheye_craters", hops=1)
        targets = {r["target"] for r in defect["relations"] if r["relation"] == "addressed_by"}
        assert {"SOP-PAINT-007", "TSG-PAINT-002"} <= targets
        assert kg.search_entities(session, "SILVER", kind="batch")


def test_graph_lookup_answers_a_multi_hop_question() -> None:
    """BOOTH-05 → its batch → material BC-SILVER-455 → INC-PAINT-002 (another booth)."""
    _seeded()
    with get_session_factory()() as session:
        out = kg.graph_lookup(session, "BOOTH-05", defect="fisheye_craters")
        assert kg.graph_lookup(session, "BOOTH-99")["found"] is False
    docs = {d["doc_id"]: d for d in out["related_documents"]}
    assert docs["INC-PAINT-007"]["hops"] == 1
    inc2 = docs["INC-PAINT-002"]
    assert inc2["matches_defect"] and inc2["hops"] == 3
    assert inc2["path"][-1] == "INC-PAINT-002 --involved--> BC-SILVER-455"
    assert inc2["quote"] and inc2["quote"] in load_corpus().docs["INC-PAINT-002"].body
    # Documents about the event's defect come first.
    flags = [d["matches_defect"] for d in out["related_documents"]]
    assert flags == sorted(flags, reverse=True)


def test_full_config_is_the_default() -> None:
    assert FULL == RetrievalConfig()


# --- API: the retrieval inspector and the graph explorer --------------------------------

KEY = {"X-PaintOps-Key": "paintops-dev-key"}


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from app.graph.builder import reset_compiled_graph
    from app.main import app

    reset_compiled_graph()
    with TestClient(app) as c:
        yield c
    reset_compiled_graph()


def test_inspector_endpoint_shows_every_stage(client) -> None:
    _seeded()
    body = client.get("/api/rag/search", params={"q": "synthetic paint inspection", "defect": "fisheye_craters", "booth_id": "BOOTH-05"}).json()
    assert body["booth_type"] == "base" and body["searched_query"].startswith("fisheye craters")
    for stage in ("bm25", "vector", "fused", "reranked", "results"):
        assert body[stage], stage
    assert body["citation_check"]["kept"] == [r["doc_id"] for r in body["results"]]
    off = client.get("/api/rag/search", params={"q": "craters", "rerank": "false", "bm25": "false"}).json()
    assert "reranked" not in off and "bm25" not in off and off["config"]["rerank"] is False
    assert client.get("/api/rag/search", params={"defect": "nope"}).status_code == 422
    assert client.get("/api/rag/search", params={"q": "x", "booth_id": "BOOTH-99"}).status_code == 404
    assert client.get("/api/rag/search").status_code == 422


def test_inspector_replays_an_investigation(client) -> None:
    r = client.post("/api/scenarios/line02_fisheye", headers=KEY)
    assert r.status_code == 202, r.text
    inv_id = r.json()["investigation_id"]
    with client.stream("GET", f"/api/investigations/{inv_id}/stream") as stream:
        for _ in stream.iter_lines():
            pass
    body = client.get("/api/rag/search", params={"investigation_id": inv_id}).json()
    ctx = body["investigation"]
    assert ctx["defect"] == "fisheye_craters" and ctx["agent_query"] == "fisheye_craters"
    assert {c["doc_id"] for c in ctx["cited"]} >= {r["doc_id"] for r in body["results"][:3]}
    assert client.get("/api/rag/search", params={"investigation_id": "missing"}).status_code == 404


def test_graph_explorer_endpoints(client) -> None:
    _seeded()
    found = client.get("/api/kg/entities", params={"q": "BOOTH-0", "kind": "booth"}).json()
    assert len(found) == 9
    ent = client.get("/api/kg/entities/BOOTH-05", params={"defect": "fisheye_craters"}).json()
    assert ent["entity"]["kind"] == "booth"
    assert {"source": "BOOTH-05", "relation": "on_line", "target": "PAINT-LINE-02"} in ent["edges"]
    assert {e["id"] for e in ent["entities"]} >= {"BOOTH-05", "PAINT-LINE-02", "INC-PAINT-007"}
    assert any(d["doc_id"] == "INC-PAINT-002" for d in ent["related_documents"])
    assert client.get("/api/kg/entities/NOPE").status_code == 404
