"""Embed the SOP corpus into Chroma (if it changed) and cache the reranker model.

    python scripts/build_sop_index.py           # rebuild only when the corpus changed
    python scripts/build_sop_index.py --force   # always rebuild
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.config import get_settings
from app.rag.index import build_sop_index, embed_model
from app.rag.rerank import load_reranker


def main() -> None:
    meta = build_sop_index(force="--force" in sys.argv)
    # Load both models even when the index was current, so they are in the cache the API
    # reads offline (Compose: the index volume).
    embed_model(get_settings().embedding_model)
    meta["embedding_model"] = True
    meta["reranker"] = load_reranker() is not None
    print(meta)


if __name__ == "__main__":
    main()
