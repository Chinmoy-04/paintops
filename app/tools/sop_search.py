"""SOP retrieval tool wrapping the RAG pipeline (`app/rag/pipeline.py`)."""

from __future__ import annotations

from typing import Any

from app.rag.pipeline import search
from app.schemas.event import DEFECT_TYPES


def search_sops(defect_type: str, extra_context: str = "", top_k: int | None = None) -> list[dict[str, Any]]:
    """Retrieve SOP passages for a defect type plus free-text context.

    A known defect type also filters to the documents that address it; the query is
    rewritten with the defect's words before searching.
    """
    defect = defect_type if defect_type in DEFECT_TYPES else None
    query = f"{defect_type.replace('_', ' ')} {extra_context}".strip()
    return search(query, defect=defect, top_k=top_k).results


def search_sops_for_event(query: str, event: dict[str, Any], booth_type: str | None) -> list[dict[str, Any]]:
    """The process agent's search: its own words, rewritten and filtered with the event.

    The agent's query may be generic or name the wrong defect; the event's defect type,
    booth type and telemetry decide what is searched.
    """
    defect = event.get("defect_type")
    return search(
        query,
        defect=defect if defect in DEFECT_TYPES else None,
        booth_type=booth_type,
        telemetry=event.get("telemetry"),
    ).results
