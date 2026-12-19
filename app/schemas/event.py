"""Inspection event schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

DefectType = Literal[
    "orange_peel",
    "runs_sags",
    "dust_inclusion",
    "uneven_coverage",
    "fisheye_craters",
    "color_mismatch",
]

DEFECT_TYPES: tuple[str, ...] = (
    "orange_peel",
    "runs_sags",
    "dust_inclusion",
    "uneven_coverage",
    "fisheye_craters",
    "color_mismatch",
)

# Phase 11: what an event row holds while its image waits for the vision model, and the
# label for an image that shows no defect. Neither is a defect type, so neither is ever
# counted, investigated or ticketed.
UNCLASSIFIED = "unclassified"
NO_DEFECT = "no_defect"
NON_DEFECT_LABELS: tuple[str, ...] = (UNCLASSIFIED, NO_DEFECT)
# Base64 of a 5 MB image (the vision service's limit), plus a data-URL prefix.
MAX_IMAGE_B64 = 5_000_000 * 4 // 3 + 64


class TelemetryPayload(BaseModel):
    """Synthetic booth environment readings."""

    booth_temperature_c: float | None = None
    humidity_pct: float | None = None
    airflow_m_s: float | None = None

    model_config = ConfigDict(extra="allow")


class InspectionEventCreate(BaseModel):
    """Inbound synthetic paint-quality inspection event."""

    event_id: str = Field(..., min_length=1, max_length=128)
    timestamp: datetime
    plant_id: str = Field(..., min_length=1, max_length=64)
    production_line: str = Field(..., min_length=1, max_length=64)
    booth_id: str = Field(..., min_length=1, max_length=64)
    body_id: str = Field(..., min_length=1, max_length=64)
    # Phase 11: an event carries a defect label, or an image the vision model classifies
    # (then the label and confidence are filled in by the classify_defect node).
    defect_type: DefectType | None = None
    model_confidence: float | None = Field(None, ge=0.0, le=1.0)
    telemetry: TelemetryPayload | dict[str, Any] = Field(default_factory=dict)
    source: str = "synthetic_cv_inspection"
    image: str | None = Field(
        None, max_length=MAX_IMAGE_B64, description="Base64 PNG or JPEG of the panel (inbound only)"
    )
    image_id: str | None = Field(
        None, max_length=36, description="Set by the API: the stored image (the base64 is not kept in the run)"
    )

    @field_validator("timestamp")
    @classmethod
    def ensure_timezone_aware_or_naive_utc(cls, value: datetime) -> datetime:
        """Accept aware or naive datetimes; store as provided (UTC convention)."""
        return value

    @model_validator(mode="after")
    def label_or_image(self) -> InspectionEventCreate:
        if self.defect_type is None and not (self.image or self.image_id):
            raise ValueError("defect_type or image is required")
        if self.defect_type is not None and self.model_confidence is None:
            raise ValueError("model_confidence is required with defect_type")
        return self


class InspectionEventRead(BaseModel):
    """Persisted inspection event summary."""

    event_id: str
    timestamp: datetime
    plant_id: str
    production_line: str
    booth_id: str
    body_id: str
    defect_type: str
    model_confidence: float
    telemetry: dict[str, Any]
    source: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


def event_timestamp(event: dict[str, Any]) -> datetime:
    """Event time as naive UTC (the storage convention), from a dict or model dump."""
    raw = event.get("timestamp")
    if isinstance(raw, datetime):
        return raw.replace(tzinfo=None) if raw.tzinfo else raw
    if isinstance(raw, str):
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return parsed.replace(tzinfo=None) if parsed.tzinfo else parsed
    raise ValueError(f"Event has no usable timestamp: {raw!r}")
