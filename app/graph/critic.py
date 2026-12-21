"""Critic (Phase 10): challenge the analysis before the routing policy reads it.

Checks, in both modes:
- missing checks: a specialist that failed or skipped tools ("Not checked: ...") is sent
  back for one more round, with a note naming what to do;
- unsupported claims: a finding whose confidence is well above what its own tool results
  support (the specialist's rule-based `assess()` read of the same results, or of no
  results when it called no tool) is lowered to that reading; a finding that names a
  document id that does not exist is capped at 0.4;
- the supervisor's second round: those specialists are sent back once.
With a real model, the model also reviews each finding against its tool results. Its flags
are listed; a flagged finding is capped at 0.4 only when the rule-based reading agrees that
the tool results show no signal (< 0.5): measured in the first Phase 10 run, the 3B model's
flags alone also capped findings that had found the planted cause.

The critic can lower confidence; it never raises severity: the severity after the critic
is at most the severity before its first pass. It sends back at most once.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from pydantic import BaseModel, Field, ValidationError

from app.config import get_settings
from app.graph.specialists import SPECS
from app.memory.cases import latest_findings

logger = logging.getLogger(__name__)

# A finding is "unsupported" when its confidence exceeds the rule-based reading of its
# own tool results by more than this, and that reading found no signal (< 0.5).
SUPPORT_MARGIN = 0.15
CAP_UNSUPPORTED = 0.4
SEVERITY_RANK = {"low": 0, "medium": 1, "high": 2, "critical": 3}


class ModelIssue(BaseModel):
    specialist: str
    claim: str = Field(..., max_length=300)
    problem: str = Field(..., max_length=300)


class ModelReview(BaseModel):
    issues: list[ModelIssue] = Field(default_factory=list, max_length=8)


def _tool_results(finding: dict[str, Any]) -> dict[str, Any]:
    latest: dict[str, Any] = {}
    for call in finding.get("tool_calls") or []:
        latest[call["name"]] = call.get("result")
    return latest


def _text(finding: dict[str, Any]) -> str:
    return " ".join([finding.get("hypothesis") or "", *(finding.get("evidence") or [])])


REVIEW_PROMPT = (
    "You check a SYNTHETIC paint-defect investigation. For each finding below, compare its "
    "hypothesis and evidence with the tool results it is based on. List only claims the tool "
    "results do not support (invented numbers or ids, a cause the results do not show). "
    'Reply with ONLY a JSON object: {"issues": [{"specialist": name, "claim": text, "problem": text}]}. '
    "An empty list is fine.\n\n{findings}"
)


def model_review(findings: list[dict[str, Any]]) -> list[ModelIssue]:
    from app.graph.specialists.base import _json_object
    from app.services.llm import get_chat_model

    blocks = [
        f"[{f['specialist']}] hypothesis: {f['hypothesis']}\nevidence: {f.get('evidence')}\n"
        f"tool results: {json.dumps(_tool_results(f), default=str)[:1500]}"
        for f in findings
        if f.get("status") == "ok"
    ]
    if not blocks:
        return []
    reply = get_chat_model(base=True).invoke(REVIEW_PROMPT.replace("{findings}", "\n\n".join(blocks)))
    text = reply.content if isinstance(reply.content, str) else json.dumps(reply.content)
    return ModelReview.model_validate_json(_json_object(text)).issues


def review(state: dict[str, Any]) -> dict[str, Any]:
    """The critic's verdict: issues, lowered findings, and who to send back (first pass only)."""
    event = state.get("event") or {}
    first_pass = int(state.get("critique_round") or 0) == 0
    findings = latest_findings(state.get("findings") or [])
    flags = (state.get("analysis") or {}).get("citation_flags") or []
    issues: list[dict[str, Any]] = []
    send_back: dict[str, list[str]] = {}
    lowered: dict[str, tuple[float, str]] = {}

    def lower(name: str, to: float, why: str) -> None:
        current = lowered.get(name, (None, ""))[0]
        if current is None or to < current:
            lowered[name] = (round(to, 2), why)

    for f in findings:
        name = f["specialist"]
        if f["status"] == "failed":
            issues.append({"specialist": name, "kind": "missing_check", "detail": f"specialist failed: {f.get('error')}"})
            send_back.setdefault(name, []).append(f"Your first attempt failed ({f.get('error')}). Run your checks again.")
            continue
        skipped = [e.removeprefix("Not checked:").strip() for e in f.get("evidence") or [] if e.startswith("Not checked:")]
        if skipped:
            issues.append({"specialist": name, "kind": "missing_check", "detail": f"tools not called: {', '.join(skipped)}"})
            send_back.setdefault(name, []).append(f"Call these tools before you answer: {', '.join(skipped)}.")
        if name in SPECS:
            reading = SPECS[name].assess(event, _tool_results(f))
            if reading.confidence < 0.5 and f["confidence"] > reading.confidence + SUPPORT_MARGIN:
                why = (
                    f"confidence {f['confidence']} is above what its tool results support; "
                    f"the rule-based reading gives {reading.confidence}: {reading.hypothesis}"
                )
                issues.append({"specialist": name, "kind": "unsupported_claim", "detail": why})
                lower(name, reading.confidence, why)
        for flag in flags:
            if not flag.get("removed") and flag.get("doc_id") and flag["doc_id"] in _text(f).upper():
                why = f"names {flag['doc_id']}, which does not exist"
                issues.append({"specialist": name, "kind": "unsupported_claim", "detail": why})
                lower(name, min(f["confidence"], CAP_UNSUPPORTED), why)

    model_error = None
    if not get_settings().demo_mode:
        try:
            known = {f["specialist"]: f for f in findings}
            for issue in model_review(findings):
                f = known.get(issue.specialist)
                if f is None:
                    continue
                why = f"model critic: {issue.claim!r}: {issue.problem}"
                code_agrees = issue.specialist in SPECS and SPECS[issue.specialist].assess(event, _tool_results(f)).confidence < 0.5
                issues.append(
                    {"specialist": issue.specialist, "kind": "unsupported_claim" if code_agrees else "model_note", "detail": why}
                )
                if code_agrees:
                    lower(issue.specialist, min(f["confidence"], CAP_UNSUPPORTED), why)
        except Exception as exc:  # noqa: BLE001  (a model failure never sinks the run)
            model_error = f"{type(exc).__name__}: {exc}"[:300]
            logger.warning("model critic failed: %s", model_error)

    plan = state.get("plan") or {}
    if first_pass:
        for name in plan.get("second_round") or []:
            reason = "; ".join(plan.get("reasons") or []) or "the supervisor asked for it"
            send_back.setdefault(name, []).append(
                f"Second round requested by the supervisor: {reason}. Call your tools again before you answer."
            )
    else:
        for issue in issues:
            if issue["kind"] == "missing_check":
                issue["detail"] += " (still missing after the send-back)"
        send_back = {}

    reviewed = []
    for f in findings:
        if f["specialist"] in lowered and lowered[f["specialist"]][0] < f["confidence"]:
            to, why = lowered[f["specialist"]]
            f = {**f, "confidence": to, "confidence_before_critic": f["confidence"], "critic_note": why}
        reviewed.append(f)
    return {
        "pass": int(state.get("critique_round") or 0) + 1,
        "issues": issues,
        "send_back": send_back,
        "lowered": {k: v[0] for k, v in lowered.items()},
        "model_error": model_error,
        "reviewed_findings": reviewed,
    }


def cap_severity(severity: str, ceiling: str | None) -> str:
    """Never above the ceiling (the severity before the critic's first pass)."""
    if ceiling and SEVERITY_RANK.get(severity, 0) > SEVERITY_RANK.get(ceiling, 0):
        return ceiling
    return severity
