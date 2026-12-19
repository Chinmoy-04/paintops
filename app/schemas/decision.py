"""Human approval decision schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator


class TicketDraftEdit(BaseModel):
    """Phase 10: fields of the draft the reviewer may change before approving it."""

    title: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = Field(default=None, min_length=1)
    priority: Literal["low", "medium", "high", "critical"] | None = None
    ticket_type: Literal["quality_inspection", "maintenance_inspection"] | None = None


class DecisionRequest(BaseModel):
    """Reviewer decision payload for resuming a paused investigation."""

    decision: Literal["approved", "rejected", "revise"]
    reviewer: str = Field(..., min_length=1, max_length=128)
    comment: str | None = None
    # Phase 10: approve the draft as edited by the reviewer.
    ticket_draft: TicketDraftEdit | None = None

    @model_validator(mode="after")
    def _edits_only_with_approval(self) -> DecisionRequest:
        if self.ticket_draft is not None and self.decision != "approved":
            raise ValueError("ticket_draft edits are only accepted with decision 'approved'")
        return self


class DecisionResponse(BaseModel):
    """Outcome after resuming the graph with a decision."""

    investigation_id: str
    status: str
    ticket_id: str | None = None
    message: str
