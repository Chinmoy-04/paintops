"""Turn an outbox row into an email's subject and text. n8n delivers it (Phase 6).

The API writes the words, so every kind reads the same whichever workflow sends it;
n8n decides who receives each kind and does the sending.
"""

from __future__ import annotations

from typing import Any

from app.config import get_settings
from app.database.models import Investigation, NotificationOutbox

KINDS = ("approval_needed", "approval_escalation", "ticket_created", "approval_rejected")
MAX_ATTEMPTS = 3


def _context(inv: Investigation | None) -> dict[str, Any]:
    event = inv.event if inv else None
    return {
        "booth": event.booth_id if event else "unknown booth",
        "defect": (event.defect_type if event else "unknown defect").replace("_", " "),
        "severity": (inv.severity if inv else None) or "unknown",
        "title": (inv.proposed_action if inv else None) or "(no ticket draft)",
    }


def render(row: NotificationOutbox, inv: Investigation | None) -> tuple[str, str]:
    """Subject and plain-text body for one notification."""
    c = _context(inv)
    payload = row.payload_json or {}
    link = f"{get_settings().web_base_url.rstrip('/')}/#/investigations/{row.investigation_id}"
    where = f"{c['defect']} at {c['booth']}"

    if row.kind == "approval_needed":
        subject = f"[PaintOps] Approval needed: {where} ({c['severity']})"
        lines = [
            f"A {c['severity']}-severity investigation of {where} needs a decision.",
            f"Draft ticket: {c['title']}",
            "Approve, reject, or request a revision in the review inbox.",
        ]
    elif row.kind == "approval_escalation":
        waited = payload.get("waited_minutes")
        waited_text = f"{waited} minutes" if waited is not None else "too long"
        subject = f"[PaintOps] Escalation: {where} waiting {waited_text}"
        lines = [
            f"The investigation of {where} ({c['severity']} severity) has waited "
            f"{waited_text} for a decision.",
            f"Draft ticket: {c['title']}",
        ]
    elif row.kind == "ticket_created":
        subject = f"[PaintOps] Ticket created: {where}"
        lines = [
            f"{payload.get('reviewer') or 'A reviewer'} approved the action for {where}.",
            f"Ticket: {payload.get('ticket_id')}  ({c['title']})",
        ]
    elif row.kind == "approval_rejected":
        subject = f"[PaintOps] Rejected: {where}"
        lines = [
            f"{payload.get('reviewer') or 'A reviewer'} rejected the draft ticket for {where}. "
            "No ticket was created.",
        ]
    else:
        subject = f"[PaintOps] {row.kind}: {where}"
        lines = [f"Notification {row.kind} for {where}."]

    lines += ["", f"Open the investigation: {link}", "", "SYNTHETIC DEMO DATA. Not for production decisions."]
    return subject, "\n".join(lines)


def notification_dict(row: NotificationOutbox, inv: Investigation | None) -> dict[str, Any]:
    subject, text = render(row, inv)
    return {
        "notification_id": row.notification_id,
        "investigation_id": row.investigation_id,
        "kind": row.kind,
        "status": row.status,
        "attempts": row.attempts,
        "payload": row.payload_json or {},
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "sent_at": row.sent_at.isoformat() if row.sent_at else None,
        "subject": subject,
        "text": text,
    }
