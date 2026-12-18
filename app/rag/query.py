"""Query rewriting from the event context.

The agent's own query can be generic ("synthetic paint inspection": the Phase 7 real-model
runs never named the defect). The event already says what matters, so the query that is
actually searched is built from it: the defect's words and telemetry readings outside the
SOPs' demo windows. The agent's words are kept at the end. The booth's coat is not added as
words: it is a metadata filter already, and as words it made the reranker prefer
"Applicable station: basecoat booths" lines over the checks themselves.
"""

from __future__ import annotations

from typing import Any

DEFECT_TERMS = {
    "orange_peel": "orange peel texture levelling",
    "runs_sags": "runs sags drips film flow on vertical panels",
    "dust_inclusion": "dust inclusion particles fibres in the film",
    "uneven_coverage": "uneven coverage thin film stripes",
    "fisheye_craters": "fisheye craters contamination",
    "color_mismatch": "colour mismatch shade flop reference panel",
}

# The demo windows named in the SOPs (SOP-PAINT-017, SOP-PAINT-012): synthetic values.
HUMIDITY_HIGH_PCT = 65.0
AIRFLOW_LOW_M_S = 1.8
TEMPERATURE_LOW_C = 21.0


def telemetry_hints(telemetry: dict[str, Any] | None) -> list[str]:
    t = telemetry or {}
    hints = []
    if (h := t.get("humidity_pct")) is not None and h > HUMIDITY_HIGH_PCT:
        hints.append("high humidity")
    if (a := t.get("airflow_m_s")) is not None and a < AIRFLOW_LOW_M_S:
        hints.append("low airflow")
    if (c := t.get("booth_temperature_c")) is not None and c < TEMPERATURE_LOW_C:
        hints.append("cold booth")
    return hints


def rewrite_query(
    query: str,
    *,
    defect: str | None = None,
    telemetry: dict[str, Any] | None = None,
) -> str:
    parts = []
    if defect in DEFECT_TERMS:
        parts.append(DEFECT_TERMS[defect])
    parts += telemetry_hints(telemetry)
    if query.strip():
        parts.append(query.strip())
    return " ".join(parts)
