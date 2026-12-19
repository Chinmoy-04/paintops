"""Deterministic routing policy — LLM cannot override these rules."""

from __future__ import annotations

from typing import Any, Literal

from langgraph.types import Send

from app.config import get_settings

Route = Literal["monitor", "action_required"]


def decide_route(
    *,
    recurrence_count: int,
    severity: str,
    high_severity_action_required: bool | None = None,
    action_threshold: int | None = None,
) -> Route:
    """
    Apply synthetic demo routing thresholds.

    action_required if recurrence >= threshold OR severity in {high, critical}
    (when high_severity_action_required is enabled). Otherwise monitor.
    """
    settings = get_settings()
    threshold = (
        action_threshold
        if action_threshold is not None
        else settings.recurrence_action_threshold
    )
    high_sev = (
        high_severity_action_required
        if high_severity_action_required is not None
        else settings.high_severity_action_required
    )

    if recurrence_count >= threshold:
        return "action_required"
    if high_sev and severity in {"high", "critical"}:
        return "action_required"
    return "monitor"


def route_from_state(state: dict[str, Any]) -> Route:
    """Conditional edge helper reading graph state."""
    return decide_route(
        recurrence_count=int(state.get("recurrence_count") or 0),
        severity=str(state.get("severity") or "low"),
    )


# A reviewer can send a draft back for revision at most this many times; after
# that only approve or reject is accepted.
MAX_REVISIONS = 2

ApprovalRoute = Literal["approved", "rejected", "revise", "revise_refused"]


def approval_route(state: dict[str, Any]) -> ApprovalRoute:
    """Route after the human review interrupt. Anything unrecognised is a rejection."""
    status = state.get("approval_status")
    if status in {"approved", "revise", "revise_refused"}:
        return status  # type: ignore[return-value]
    return "rejected"


def _specialist_payload(state: dict[str, Any], critic_notes: list[str] | None = None) -> dict[str, Any]:
    from app.memory.cases import brief_lines

    payload = {
        "event": state.get("event") or {},
        "investigation_id": state.get("investigation_id"),
        "recurrence_count": int(state.get("recurrence_count") or 0),
        "memory_lines": brief_lines(state.get("memories")),
    }
    if critic_notes:
        payload["critic_notes"] = critic_notes
    return payload


def dispatch_specialists(state: dict[str, Any]) -> list[Send]:
    """Fan out: one Send per planned specialist. They run in parallel in one step."""
    payload = _specialist_payload(state)
    return [Send(f"{name}_agent", payload) for name in state.get("specialists_planned") or []]


def critique_route(state: dict[str, Any]) -> list[Send] | str:
    """After the critic: send the named specialists back for one more round, or go on.

    The critic sets `send_back` only on its first pass, so this loop runs at most once.
    """
    send_back: dict[str, list[str]] = (state.get("critique") or {}).get("send_back") or {}
    if not send_back:
        return "route_decision"
    return [Send(f"{name}_agent", _specialist_payload(state, notes)) for name, notes in sorted(send_back.items())]


def classify_route(state: dict[str, Any]) -> Literal["valid", "invalid", "needs_label", "no_defect"]:
    """Phase 11, after classify_defect: errors end the run; an unsure image waits for a
    person; an image with no defect ends quietly; anything else is investigated."""
    if state.get("errors"):
        return "invalid"
    vision = state.get("vision") or {}
    if vision.get("status") == "needs_label":
        return "needs_label"
    if not (state.get("event") or {}).get("defect_type"):
        return "no_defect"
    return "valid"


def label_route(state: dict[str, Any]) -> Literal["valid", "no_defect"]:
    """After a person labelled the image."""
    return "valid" if (state.get("event") or {}).get("defect_type") else "no_defect"
