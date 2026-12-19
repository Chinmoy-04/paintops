"""Phase 11: event images, the gallery and the human labelling queue."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database.repository import get_event_image, get_investigation_by_event, list_event_images
from app.database.session import get_session
from app.schemas.event import DEFECT_TYPES, NO_DEFECT
from app.services.investigation_service import apply_label
from app.services.run_manager import get_run_manager
from app.services.vision import image_summary

router = APIRouter(prefix="/api", tags=["vision"])

ImageStatus = Literal["pending", "classified", "needs_label", "labelled"]


class LabelRequest(BaseModel):
    label: str = Field(..., description=f"One of: {NO_DEFECT}, {', '.join(DEFECT_TYPES)}")
    labeller: str = Field(..., min_length=1, max_length=128)


@router.get("/images")
def list_images(
    status: ImageStatus | None = None,
    limit: int = Query(48, ge=1, le=200),
    session: Session = Depends(get_session),
) -> list[dict[str, Any]]:
    """Newest images first (the gallery); `status=needs_label` is the labelling queue."""
    out = []
    for row in list_event_images(session, status=status, limit=limit):
        inv = get_investigation_by_event(session, row.event_id)
        item = image_summary(row, inv.investigation_id if inv else None)
        item["booth_id"] = inv.event.booth_id if inv and inv.event else None
        item["investigation_status"] = inv.status if inv else None
        out.append(item)
    return out


@router.get("/images/{image_id}/image")
def get_image(image_id: str, session: Session = Depends(get_session)) -> Response:
    row = get_event_image(session, image_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Image not found")
    return Response(row.image_data, media_type=row.content_type, headers={"Cache-Control": "max-age=86400"})


@router.get("/images/{image_id}/heatmap")
def get_heatmap(image_id: str, session: Session = Depends(get_session)) -> Response:
    """The Grad-CAM heatmap (RGBA PNG, same size as the image) to lay over it."""
    row = get_event_image(session, image_id)
    if row is None or row.heatmap_png is None:
        raise HTTPException(status_code=404, detail="Heatmap not found")
    return Response(row.heatmap_png, media_type="image/png", headers={"Cache-Control": "max-age=86400"})


@router.post("/investigations/{investigation_id}/label")
async def post_label(
    investigation_id: str, payload: LabelRequest, session: Session = Depends(get_session)
) -> dict[str, Any]:
    """Label an image the vision model was not sure about; the investigation continues."""
    if payload.label not in (NO_DEFECT, *DEFECT_TYPES):
        raise HTTPException(status_code=422, detail=f"label must be one of: {NO_DEFECT}, {', '.join(DEFECT_TYPES)}")
    try:
        return await apply_label(session, investigation_id, payload.label, payload.labeller, get_run_manager())
    except LookupError:
        raise HTTPException(status_code=404, detail="Investigation not found") from None
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from None
