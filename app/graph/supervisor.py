"""Dynamic supervisor (Phase 10): what to ADD on top of the fixed defect -> specialists map.

The fixed map (`specialists.plan_for`) is always kept. On top of it:
- rules (both modes) add the history specialist when the defect recurs or memory holds
  related cases, and ask for a second round when the reviewer rejected or revised the last
  case of this defect at this booth;
- with a real model, the model may add more specialists or a second round.
Anything a rule or the model names that is not a known specialist is ignored, and nothing
is ever removed.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from pydantic import BaseModel, Field, ValidationError

from app.config import get_settings
from app.graph.specialists import SPECS, plan_for

logger = logging.getLogger(__name__)

DESCRIPTIONS = {
    "environment": "booth telemetry against its own baseline",
    "equipment": "maintenance history and the booth's defect mix",
    "history": "recurrence across booths of the line and shifts; similar past cases",
    "process": "material batch, viscosity, SOP retrieval and the knowledge graph",
}


class PlanAddition(BaseModel):
    """What the model may propose. Validated; unknown names are dropped afterwards."""

    add: list[str] = Field(default_factory=list, max_length=4)
    second_round: list[str] = Field(default_factory=list, max_length=4)
    reason: str = Field(default="", max_length=400)


def rule_additions(state: dict[str, Any], base: list[str]) -> PlanAddition:
    event = state.get("event") or {}
    memories = state.get("memories") or {}
    cases = memories.get("similar_cases") or []
    add: list[str] = []
    reasons: list[str] = []
    recurrence = int(state.get("recurrence_count") or 0)
    if "history" not in base and (recurrence >= 2 or cases or memories.get("known_issues")):
        add.append("history")
        reasons.append(
            f"recurrence {recurrence} and {len(cases)} similar past case(s): check the pattern across booths and shifts"
        )
    disputed = [
        c
        for c in cases
        if c.get("booth_id") == event.get("booth_id")
        and c.get("defect_type") == event.get("defect_type")
        and (c.get("outcome") == "rejected" or c.get("revision_notes"))
    ]
    second: list[str] = []
    if disputed:
        last = disputed[0]
        said = last.get("review_comment") or "; ".join(last.get("revision_notes") or []) or "no comment"
        second = [name for name in base if name != "process"]
        reasons.append(
            f"the reviewer disputed case {str(last['investigation_id'])[:8]} of this defect here ({said!r}): "
            "re-check after the first findings"
        )
    return PlanAddition(add=add, second_round=second, reason="; ".join(reasons))


PLAN_PROMPT = (
    "You plan a SYNTHETIC paint-defect investigation. These specialists are already planned: {base}.\n"
    "Available specialists: {available}.\n"
    "Event: {event}\nSame-booth recurrence in the window: {recurrence}\n"
    "From memory:\n{memory}\n"
    "You may ADD specialists (never remove) and name specialists to run a second time after the "
    "first findings. Reply with ONLY a JSON object: "
    '{{"add": [names], "second_round": [names], "reason": "one sentence"}}. '
    "Empty lists are fine."
)


def model_additions(state: dict[str, Any], base: list[str]) -> PlanAddition:
    from app.graph.specialists.base import _json_object
    from app.memory.cases import brief_lines
    from app.services.llm import get_chat_model

    prompt = PLAN_PROMPT.format(
        base=", ".join(base),
        available="; ".join(f"{k}: {v}" for k, v in DESCRIPTIONS.items()),
        event=json.dumps(state.get("event") or {}, default=str),
        recurrence=int(state.get("recurrence_count") or 0),
        memory="\n".join(brief_lines(state.get("memories"))) or "(nothing)",
    )
    reply = get_chat_model(base=True).invoke(prompt)
    text = reply.content if isinstance(reply.content, str) else json.dumps(reply.content)
    return PlanAddition.model_validate_json(_json_object(text))


def plan(state: dict[str, Any]) -> dict[str, Any]:
    """The planned specialists and a record of what was added and why."""
    defect = str((state.get("event") or {}).get("defect_type"))
    base = plan_for(defect)
    parts = [rule_additions(state, base)]
    source, error = "rules", None
    if not get_settings().demo_mode:
        try:
            parts.append(model_additions(state, base))
            source = "rules+model"
        except Exception as exc:  # noqa: BLE001  (a model failure never sinks the run)
            # The fixed plan and the rules still stand; the failure is recorded.
            error = f"{type(exc).__name__}: {exc}"[:300]
            logger.warning("supervisor model call failed: %s", error)
    added: list[str] = []
    second: list[str] = []
    for part in parts:
        added += [n for n in part.add if n in SPECS and n not in base and n not in added]
        second += [n for n in part.second_round if n in SPECS and n not in second]
    planned = base + added
    second = [n for n in second if n in planned]
    return {
        "planned": planned,
        "plan": {
            "base": base,
            "added": added,
            "second_round": second,
            "reasons": [p.reason for p in parts if p.reason],
            "source": source,
            "error": error,
        },
    }
