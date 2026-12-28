"""Cross-encoder reranking: reads query and passage together and scores the pair.

Far better at relevance than comparing two separate embeddings, and far slower (one model
pass per pair), so it only reorders the short list the fast retrievers produce.
"""

from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import get_settings

logger = logging.getLogger(__name__)


@lru_cache(maxsize=2)
def _model(name: str) -> Any:
    onnx_dir = get_settings().onnx_dir
    if onnx_dir:
        from app.rag.onnx_models import OnnxCrossEncoder

        return OnnxCrossEncoder(Path(onnx_dir) / "reranker")

    from sentence_transformers import CrossEncoder

    return CrossEncoder(name)


def load_reranker() -> Any | None:
    """The cross-encoder, loaded once; None (with a warning) when it cannot be loaded."""
    try:
        return _model(get_settings().reranker_model)
    except Exception as exc:  # noqa: BLE001 — retrieval still works without it
        logger.warning("Reranker unavailable; results keep the fused order: %s", exc)
        return None


def rerank_scores(query: str, passages: list[str]) -> list[float] | None:
    model = load_reranker()
    if model is None or not passages:
        return None
    return [float(s) for s in model.predict([(query, p) for p in passages], show_progress_bar=False)]
