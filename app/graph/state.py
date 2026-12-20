"""LangGraph state definition for the PaintOps parent graph."""

import operator
from typing import Annotated, Any, Literal, TypedDict


class PaintOpsState(TypedDict, total=False):
    """Shared graph state. Raw data lives here; prompts are built inside nodes.

    Most keys are plain: a node's return value overwrites them. `findings` has a
    reducer (operator.add), so the specialists running in parallel each append
    their Finding instead of overwriting each other's.
    """

    event: dict[str, Any]
    investigation_id: str
    thread_id: str

    # Phase 11: what the vision model (or a person) said about the event's image:
    # image_id, status, predicted, confidence, probabilities, label, label_source.
    vision: dict[str, Any]

    recent_events: list[dict[str, Any]]
    recurrence_count: int

    # Phase 10: long-term memory recalled at the start (similar cases, known issues).
    memories: dict[str, Any]
    specialists_planned: list[str]
    # What the supervisor added on top of the fixed map, specialists it wants to run a
    # second time (sent back once by the critic), and why.
    plan: dict[str, Any]
    findings: Annotated[list[dict[str, Any]], operator.add]

    sop_results: list[dict[str, Any]]
    analysis: dict[str, Any]
    # Phase 10: the critic's review, how many times it has run, and the findings after it
    # (one per specialist, confidence possibly lowered).
    critique: dict[str, Any]
    critique_round: int
    reviewed_findings: list[dict[str, Any]]
    severity: Literal["low", "medium", "high", "critical"]
    route: Literal["monitor", "action_required"]

    ticket_draft: dict[str, Any]
    approval_decision: dict[str, Any]
    approval_status: Literal["approved", "rejected", "revise", "revise_refused"]
    reviewer: str
    review_comment: str
    revision_notes: list[str]
    revision_count: int
    ticket_id: str
    notification: dict[str, Any]

    # Phase 10 time travel: the investigation this run was forked from (what-if runs write
    # no memory).
    fork_of: str

    # Phase 12: the model this run uses (base or fine-tuned), fixed when the run starts so
    # a resume after the review keeps it. Not set in demo mode.
    llm_model: str

    errors: list[str]
