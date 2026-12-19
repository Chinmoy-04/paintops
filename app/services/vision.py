"""Client for the vision service (Phase 11) and image checks done at the API edge."""

from __future__ import annotations

import base64
import binascii
from typing import Any

import httpx

from app.config import get_settings
from app.database.models import EventImage

# Magic bytes of the two formats the vision service reads.
_SIGNATURES = {b"\x89PNG\r\n\x1a\n": "image/png", b"\xff\xd8\xff": "image/jpeg"}


def decode_upload(b64: str) -> tuple[bytes, str]:
    """Base64 (or a data URL) -> (bytes, content type). ValueError if it is not PNG/JPEG."""
    if b64.startswith("data:") and "," in b64[:100]:
        b64 = b64.split(",", 1)[1]
    try:
        raw = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("image is not valid base64") from None
    for magic, content_type in _SIGNATURES.items():
        if raw.startswith(magic):
            return raw, content_type
    raise ValueError("image must be a PNG or JPEG")


def vision_client() -> httpx.Client:
    """The HTTP client for the vision service (tests replace this with an in-process one)."""
    settings = get_settings()
    return httpx.Client(base_url=settings.vision_url, timeout=settings.vision_timeout_s)


def classify_image(data: bytes) -> dict[str, Any]:
    """POST the image to /classify. Raises httpx errors when the service fails."""
    with vision_client() as client:
        response = client.post("/classify", json={"image": base64.b64encode(data).decode()})
        response.raise_for_status()
        return response.json()


def image_summary(row: EventImage, investigation_id: str | None = None) -> dict[str, Any]:
    """An image row for the API: metadata and URLs, not the bytes."""
    return {
        "image_id": row.image_id,
        "event_id": row.event_id,
        "investigation_id": investigation_id,
        "status": row.status,
        "predicted_type": row.predicted_type,
        "confidence": row.confidence,
        "probabilities": row.probabilities_json,
        "model_version": row.model_version,
        "error": row.error,
        "label": row.label,
        "labelled_by": row.labelled_by,
        "labelled_at": row.labelled_at.isoformat() if row.labelled_at else None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "image_url": f"/api/images/{row.image_id}/image",
        "heatmap_url": f"/api/images/{row.image_id}/heatmap" if row.heatmap_png else None,
    }
