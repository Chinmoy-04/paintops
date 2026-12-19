"""Citation check: every SOP a ticket cites must exist and contain the supporting text.

A citation is kept only if
  1. its document exists in the corpus,
  2. its quote (the passage retrieval matched) is really in that document, and
  3. the document addresses the event's defect (its `defects` metadata names it or "all").
Anything else is removed and flagged with the reason. Document ids named in the findings'
text that do not exist (a model inventing "SOP-PAINT-099") are flagged too; the text
itself is left as written, so the reviewer sees what the model said.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

from app.rag.corpus import load_corpus

# Loose id shapes a model might write, valid or not (SOP-PAINT-99, TSG-PAINT-0012).
MENTIONED_ID = re.compile(r"\b(?:SOP|TSG|INC)-PAINT-\d+\b", re.IGNORECASE)


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def check_citations(
    refs: list[dict[str, Any]], defect: str | None, texts: Iterable[str] = ()
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (kept references, flags). One kept reference per document."""
    corpus = load_corpus()
    kept: list[dict[str, Any]] = []
    flags: list[dict[str, Any]] = []
    seen: set[str] = set()
    for ref in refs:
        doc_id = str(ref.get("doc_id") or "")
        if doc_id in seen:
            continue
        doc = corpus.docs.get(doc_id)
        reason = None
        if doc is None:
            reason = "document does not exist in the SOP library"
        elif not ref.get("quote") or _norm(str(ref["quote"])) not in _norm(doc.body):
            reason = "supporting text not found in the document"
        elif not doc.addresses(defect):
            reason = f"document does not address {defect}"
        if reason:
            flags.append({"doc_id": doc_id or None, "reason": reason, "removed": True})
            continue
        seen.add(doc_id)
        kept.append(ref)

    for text in texts:
        for raw in MENTIONED_ID.findall(text or ""):
            doc_id = raw.upper()
            if doc_id not in corpus.docs and not any(f["doc_id"] == doc_id for f in flags):
                flags.append({"doc_id": doc_id, "reason": "named in a finding but does not exist", "removed": False})
    return kept, flags
