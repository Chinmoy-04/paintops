"""GET /api/observability: what the UI's Observability page shows (Phase 8).

Read from the stored `run_finished` steps, which carry each run's duration, model calls,
tokens and trace id, so the numbers survive an API restart (Prometheus counters do
not). Runs from before Phase 8 have no duration in their step and are left out.
"""

from __future__ import annotations

from statistics import mean, quantiles
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.models import Investigation, InvestigationStep
from app.database.session import get_session
from app.observability.ids import trace_id_for
from app.observability.tracing import trace_url
from app.services.run_manager import get_run_manager

router = APIRouter(prefix="/api", tags=["observability"])


def _p(values: list[float], q: int) -> float | None:
    """The q-th percentile (nearest rank); None with no data."""
    if not values:
        return None
    if len(values) == 1:
        return round(values[0], 3)
    return round(quantiles(values, n=100, method="inclusive")[q - 1], 3)


@router.get("/observability")
def observability(
    runs: int = Query(100, ge=1, le=1000, description="How many recent runs the tiles cover"),
    limit: int = Query(25, ge=1, le=200, description="How many investigations the table lists"),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    settings = get_settings()
    steps = session.scalars(
        select(InvestigationStep)
        .where(InvestigationStep.kind == "run_finished")
        .order_by(InvestigationStep.step_id.desc())
        .limit(runs)
    ).all()
    measured = [s for s in steps if (s.payload_json or {}).get("duration_s") is not None]

    starts = [s.payload_json["duration_s"] for s in measured if s.payload_json.get("mode") == "start"]
    prompt = sum(int(s.payload_json.get("prompt_tokens") or 0) for s in measured)
    completion = sum(int(s.payload_json.get("completion_tokens") or 0) for s in measured)

    # Per investigation: every run (start and each resume after a decision) added up.
    per_inv: dict[str, dict[str, Any]] = {}
    for s in measured:
        p = s.payload_json
        row = per_inv.setdefault(
            s.investigation_id,
            {"runs": 0, "duration_s": 0.0, "model_calls": 0, "tokens": 0, "last_run_at": s.ts.isoformat() if s.ts else None},
        )
        row["runs"] += 1
        row["duration_s"] = round(row["duration_s"] + float(p["duration_s"]), 3)
        row["model_calls"] += int(p.get("model_calls") or 0)
        row["tokens"] += int(p.get("prompt_tokens") or 0) + int(p.get("completion_tokens") or 0)

    ids = list(per_inv)[:limit]
    investigations = {
        inv.investigation_id: inv
        for inv in session.scalars(select(Investigation).where(Investigation.investigation_id.in_(ids))).all()
    }
    table = []
    for investigation_id in ids:
        inv = investigations.get(investigation_id)
        event = inv.event if inv else None
        table.append(
            {
                "investigation_id": investigation_id,
                "status": inv.status if inv else "unknown",
                "booth_id": event.booth_id if event else None,
                "defect_type": event.defect_type if event else None,
                "trace_id": trace_id_for(investigation_id),
                "trace_url": trace_url(investigation_id),
                **per_inv[investigation_id],
            }
        )

    try:
        in_progress = get_run_manager().active_count
    except RuntimeError:
        in_progress = 0
    tokens = prompt + completion
    return {
        "tracing": bool(settings.langfuse_public_key and settings.langfuse_secret_key),
        "links": {
            "langfuse": f"{settings.langfuse_public_url.rstrip('/')}/project/{settings.langfuse_project_id}/traces"
            if settings.langfuse_public_key
            else None,
            "grafana": settings.grafana_url or None,
        },
        "runs_measured": len(measured),
        "runs_in_progress": in_progress,
        "latency": {
            "start_runs": len(starts),
            "p50_s": _p(starts, 50),
            "p95_s": _p(starts, 95),
            "mean_s": round(mean(starts), 3) if starts else None,
        },
        "model": {
            "name": settings.llm_model if not settings.demo_mode else "demo_scripted",
            "calls": sum(int(s.payload_json.get("model_calls") or 0) for s in measured),
            "prompt_tokens": prompt,
            "completion_tokens": completion,
        },
        "cost": {
            "per_1k_tokens": settings.llm_cost_per_1k_tokens,
            "estimated": round(tokens / 1000 * settings.llm_cost_per_1k_tokens, 4),
        },
        "investigations": table,
    }
