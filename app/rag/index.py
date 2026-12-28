"""The vector side of retrieval: LlamaIndex embeds the corpus chunks into Chroma.

Each chunk is stored with boolean metadata flags (`defect_orange_peel`, `defect_all`,
`booth_clear`, `booth_all`, ...) so Chroma can filter on defect and booth type before
ranking. The collection records the corpus fingerprint; a changed corpus is re-embedded on
the next build or search.

The embedding model is loaded once per process (it used to be rebuilt on every search,
about 10 s each).
"""

from __future__ import annotations

import logging
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.rag.corpus import Chunk, Corpus, load_corpus

logger = logging.getLogger(__name__)

COLLECTION = "paintops_sops"
_lock = threading.Lock()


@lru_cache(maxsize=2)
def embed_model(model_name: str) -> Any:
    onnx_dir = get_settings().onnx_dir
    if onnx_dir:
        from app.rag.onnx_models import OnnxEmbedding

        return OnnxEmbedding(Path(onnx_dir) / "embedder")

    from huggingface_hub import constants
    from llama_index.embeddings.huggingface import HuggingFaceEmbedding

    # LlamaIndex's default cache is the user's own (~/.cache/llama_index), which in Docker
    # is not on the shared volume: init downloaded the model there and the API, not
    # finding it, went to the Hub again. Use the Hugging Face cache (HF_HOME) instead.
    return HuggingFaceEmbedding(model_name=model_name, cache_folder=constants.HF_HUB_CACHE)


@lru_cache(maxsize=2)
def _client(chroma_dir: str) -> Any:
    import chromadb

    Path(chroma_dir).mkdir(parents=True, exist_ok=True)
    return chromadb.PersistentClient(path=chroma_dir)


def chunk_metadata(corpus: Corpus, chunk: Chunk) -> dict[str, Any]:
    doc = corpus.docs[chunk.doc_id]
    meta: dict[str, Any] = {
        "doc_id": doc.doc_id,
        "parent_id": chunk.parent_id,
        "title": doc.title,
        "doc_type": doc.doc_type,
    }
    meta.update({f"defect_{d}": True for d in doc.defects})
    meta.update({f"booth_{b}": True for b in doc.booth_types})
    return meta


def chroma_where(
    defect: str | None, booth_type: str | None, doc_ids: set[str] | None = None
) -> dict[str, Any] | None:
    """A Chroma `where` filter for the metadata flags above (None = no filter)."""
    clauses: list[dict[str, Any]] = []
    if defect:
        clauses.append({"$or": [{f"defect_{defect}": True}, {"defect_all": True}]})
    if booth_type:
        clauses.append({"$or": [{f"booth_{booth_type}": True}, {"booth_all": True}]})
    if doc_ids is not None:
        clauses.append({"doc_id": {"$in": sorted(doc_ids)}})
    if not clauses:
        return None
    return clauses[0] if len(clauses) == 1 else {"$and": clauses}


def _current(collection: Any, corpus: Corpus) -> bool:
    meta = collection.metadata or {}
    return meta.get("fingerprint") == corpus.fingerprint and collection.count() == len(corpus.chunks)


def build_sop_index(*, force: bool = False) -> dict[str, Any]:
    """Embed the corpus into Chroma unless the stored collection already matches it.

    A failure (no model download, no Chroma) is reported, not raised: retrieval then runs
    on BM25 alone.
    """
    settings = get_settings()
    corpus = load_corpus()
    out = {
        "documents": len(corpus.docs),
        "chunks": len(corpus.chunks),
        "vector_index": False,
        "rebuilt": False,
        "error": None,
        "chroma_dir": settings.chroma_dir,
    }
    try:
        with _lock:
            out["rebuilt"] = _ensure_collection(corpus, force=force)
        out["vector_index"] = True
    except Exception as exc:  # noqa: BLE001 — keep the demo usable offline
        out["error"] = str(exc)
        logger.warning("Vector index unavailable; retrieval uses BM25 only: %s", exc)
    return out


def _ensure_collection(corpus: Corpus, *, force: bool) -> bool:
    """Return True when the collection had to be (re)built."""
    from llama_index.core import StorageContext, VectorStoreIndex
    from llama_index.core.schema import TextNode
    from llama_index.vector_stores.chroma import ChromaVectorStore

    settings = get_settings()
    client = _client(settings.chroma_dir)
    existing = {c.name if hasattr(c, "name") else c for c in client.list_collections()}
    if COLLECTION in existing:
        collection = client.get_collection(COLLECTION)
        if not force and _current(collection, corpus):
            return False
        client.delete_collection(COLLECTION)
    collection = client.create_collection(
        COLLECTION, metadata={"hnsw:space": "cosine", "fingerprint": corpus.fingerprint}
    )
    nodes = []
    for chunk in corpus.chunks:
        meta = chunk_metadata(corpus, chunk)
        nodes.append(
            TextNode(
                id_=chunk.chunk_id,
                text=chunk.index_text,
                metadata=meta,
                excluded_embed_metadata_keys=list(meta),
                excluded_llm_metadata_keys=list(meta),
            )
        )
    storage = StorageContext.from_defaults(vector_store=ChromaVectorStore(chroma_collection=collection))
    VectorStoreIndex(nodes, storage_context=storage, embed_model=embed_model(settings.embedding_model))
    logger.info("Embedded %d chunks of %d SOP documents into Chroma", len(nodes), len(corpus.docs))
    return True


def vector_search(
    query: str,
    *,
    n: int,
    defect: str | None = None,
    booth_type: str | None = None,
    doc_ids: set[str] | None = None,
) -> list[tuple[str, float]]:
    """(chunk_id, cosine similarity) best first. Builds the collection if it is missing."""
    settings = get_settings()
    corpus = load_corpus()
    with _lock:
        _ensure_collection(corpus, force=False)
    collection = _client(settings.chroma_dir).get_collection(COLLECTION)
    embedding = embed_model(settings.embedding_model).get_query_embedding(query)
    res = collection.query(
        query_embeddings=[embedding],
        n_results=min(n, len(corpus.chunks)),
        where=chroma_where(defect, booth_type, doc_ids),
        include=["distances"],
    )
    return [(cid, 1.0 - float(dist)) for cid, dist in zip(res["ids"][0], res["distances"][0])]


def retrieve_sops(query: str, top_k: int | None = None) -> list[dict[str, Any]]:
    """Top-k SOP results for a free-text query through the full pipeline (kept for callers)."""
    from app.rag.pipeline import search

    return search(query, top_k=top_k).results
