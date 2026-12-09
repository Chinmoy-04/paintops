"""The notification outbox, for n8n: list what is waiting, queue one, report delivery.

Every route needs X-PaintOps-Key. The graph queues notifications as it runs; n8n's
notifications workflow reads the pending ones, emails them, and reports each result.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.security import require_api_key
from app.database.models import NotificationOutbox
from app.database.repository import (
    enqueue_notification,
    get_investigation,
    list_notifications,
    list_notifications_by_status,
    mark_notification_failed,
    mark_notification_sent,
)
from app.database.session import get_session
from app.services.notifications import MAX_ATTEMPTS, notification_dict

router = APIRouter(prefix="/api", tags=["notifications"], dependencies=[Depends(require_api_key)])


class NotificationCreate(BaseModel):
    investigation_id: str = Field(..., min_length=1, max_length=36)
    # n8n queues escalations; the graph queues the other kinds itself.
    kind: Literal["approval_escalation"]
    payload: dict[str, Any] = Field(default_factory=dict)


def _row(session: Session, notification_id: int) -> NotificationOutbox:
    row = session.get(NotificationOutbox, notification_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    return row


def _out(session: Session, row: NotificationOutbox) -> dict[str, Any]:
    return notification_dict(row, get_investigation(session, row.investigation_id))


@router.get("/notifications")
def list_notifications_endpoint(
    status_: Literal["pending", "sent", "failed"] = Query(default="pending", alias="status"),
    limit: int = Query(default=20, ge=1, le=100),
    session: Session = Depends(get_session),
) -> list[dict[str, Any]]:
    """Notifications in one status, oldest first, each with its email subject and text."""
    return [_out(session, row) for row in list_notifications_by_status(session, status_, limit)]


@router.post("/notifications")
def create_notification(
    payload: NotificationCreate,
    response: Response,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Queue a notification: 201 when new, 200 when that kind is already queued for it."""
    if get_investigation(session, payload.investigation_id) is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    existed = any(r.kind == payload.kind for r in list_notifications(session, payload.investigation_id))
    row = enqueue_notification(
        session, investigation_id=payload.investigation_id, kind=payload.kind, payload=payload.payload
    )
    session.commit()
    response.status_code = status.HTTP_200_OK if existed else status.HTTP_201_CREATED
    return _out(session, row)


@router.post("/notifications/{notification_id}/sent")
def notification_sent(notification_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    """Mark a notification delivered. Safe to repeat."""
    row = mark_notification_sent(session, _row(session, notification_id))
    session.commit()
    return _out(session, row)


@router.post("/notifications/{notification_id}/failed")
def notification_failed(notification_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    """Count a failed delivery; after three it is marked failed and no longer listed as pending."""
    row = mark_notification_failed(session, _row(session, notification_id), MAX_ATTEMPTS)
    session.commit()
    return _out(session, row)
