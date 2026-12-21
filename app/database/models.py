"""SQLAlchemy ORM models for PaintOps business records."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON

from app.database.session import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def new_uuid() -> str:
    return str(uuid4())


class InspectionEvent(Base):
    """Persisted synthetic inspection event."""

    __tablename__ = "inspection_events"

    event_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    plant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    production_line: Mapped[str] = mapped_column(String(64), nullable=False)
    booth_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    body_id: Mapped[str] = mapped_column(String(64), nullable=False)
    defect_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    model_confidence: Mapped[float] = mapped_column(Float, nullable=False)
    telemetry_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    source: Mapped[str] = mapped_column(String(64), default="synthetic_cv_inspection")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)

    # Phase 10: an event can have forks (time travel) besides its investigation.
    investigations: Mapped[list[Investigation]] = relationship(back_populates="event")


class Investigation(Base):
    """Investigation record linked to one inspection event."""

    __tablename__ = "investigations"
    # Phase 10: event_id is no longer unique: a fork shares its original's event. Only one
    # investigation per event has parent_investigation_id NULL (enforced in accept_event).

    investigation_id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=new_uuid
    )
    event_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("inspection_events.event_id"), nullable=False
    )
    thread_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="processing", index=True)
    recurrence_count: Mapped[int] = mapped_column(Integer, default=1)
    severity: Mapped[str | None] = mapped_column(String(16), nullable=True)
    suspected_cause: Mapped[str | None] = mapped_column(Text, nullable=True)
    evidence_json: Mapped[list[Any] | dict[str, Any] | None] = mapped_column(
        JSON, nullable=True
    )
    sop_references_json: Mapped[list[Any] | None] = mapped_column(JSON, nullable=True)
    proposed_action: Mapped[str | None] = mapped_column(Text, nullable=True)
    analysis_provider: Mapped[str | None] = mapped_column(String(64), nullable=True)
    ticket_draft_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    reviewer: Mapped[str | None] = mapped_column(String(128), nullable=True)
    review_comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    findings_json: Mapped[list[Any] | None] = mapped_column(JSON, nullable=True)
    revision_count: Mapped[int] = mapped_column(Integer, default=0)
    # Phase 10 time travel: set on a fork (a what-if run started from a checkpoint).
    parent_investigation_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("investigations.investigation_id"), nullable=True, index=True
    )
    forked_from_checkpoint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fork_edits_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=_utc_now, onupdate=_utc_now
    )

    event: Mapped[InspectionEvent] = relationship(back_populates="investigations")
    ticket: Mapped[ActionTicket | None] = relationship(
        back_populates="investigation", uselist=False
    )
    audit_events: Mapped[list[AuditEvent]] = relationship(back_populates="investigation")


class ActionTicket(Base):
    """Human-approved action ticket. Created only after approval."""

    __tablename__ = "action_tickets"
    __table_args__ = (
        UniqueConstraint("investigation_id", name="uq_ticket_investigation_id"),
    )

    ticket_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    investigation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("investigations.investigation_id"), nullable=False
    )
    event_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("inspection_events.event_id"), nullable=False
    )
    ticket_type: Mapped[str] = mapped_column(String(64), nullable=False)
    priority: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(String(256), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    sop_references_json: Mapped[list[Any] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="open")
    approved_by: Mapped[str] = mapped_column(String(128), nullable=False)
    approved_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)

    investigation: Mapped[Investigation] = relationship(back_populates="ticket")


class AuditEvent(Base):
    """Auditable workflow / API step record."""

    __tablename__ = "audit_events"

    audit_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    investigation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("investigations.investigation_id"), index=True
    )
    node_name: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(64), nullable=False)
    details_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)

    investigation: Mapped[Investigation] = relationship(back_populates="audit_events")


# ---------------------------------------------------------------------------
# Synthetic plant context (v2). Read by specialist agents' tools.
# ---------------------------------------------------------------------------


class Booth(Base):
    """A synthetic paint booth on one of the plant's lines."""

    __tablename__ = "booths"

    booth_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    plant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    production_line: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    booth_type: Mapped[str] = mapped_column(String(16), nullable=False)  # primer|base|clear


class TelemetryReading(Base):
    """Synthetic booth environment reading (one row per booth per interval)."""

    __tablename__ = "telemetry_readings"

    reading_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booth_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("booths.booth_id"), nullable=False, index=True
    )
    ts: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    temperature_c: Mapped[float] = mapped_column(Float, nullable=False)
    humidity_pct: Mapped[float] = mapped_column(Float, nullable=False)
    airflow_m_s: Mapped[float] = mapped_column(Float, nullable=False)
    filter_dp_pa: Mapped[float] = mapped_column(Float, nullable=False)


class MaintenanceLog(Base):
    """Synthetic maintenance record for booth equipment."""

    __tablename__ = "maintenance_logs"

    log_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booth_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("booths.booth_id"), nullable=False, index=True
    )
    ts: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    component: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(64), nullable=False)
    technician: Mapped[str] = mapped_column(String(64), nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="")


class MaterialBatch(Base):
    """Synthetic paint material batch loaded into a booth."""

    __tablename__ = "material_batches"

    batch_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    booth_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("booths.booth_id"), nullable=False, index=True
    )
    material: Mapped[str] = mapped_column(String(64), nullable=False)
    supplier: Mapped[str] = mapped_column(String(64), nullable=False)
    viscosity_s: Mapped[float] = mapped_column(Float, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)


class KgEntity(Base):
    """A knowledge-graph node: booth, line, equipment, batch, material, defect or document."""

    __tablename__ = "kg_entities"

    entity_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(256), nullable=False)
    props_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)


class KgRelation(Base):
    """A directed knowledge-graph edge: source --relation--> target."""

    __tablename__ = "kg_relations"
    __table_args__ = (
        UniqueConstraint("source_id", "relation", "target_id", name="uq_kg_relation"),
    )

    relation_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("kg_entities.entity_id"), nullable=False, index=True
    )
    relation: Mapped[str] = mapped_column(String(32), nullable=False)
    target_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("kg_entities.entity_id"), nullable=False, index=True
    )


class InvestigationStep(Base):
    """One streamed graph step, stored so a run can be replayed in the UI."""

    __tablename__ = "investigation_steps"
    __table_args__ = (
        UniqueConstraint("investigation_id", "seq", name="uq_step_investigation_seq"),
    )

    step_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    investigation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("investigations.investigation_id"), nullable=False, index=True
    )
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    node: Mapped[str] = mapped_column(String(64), nullable=False)
    namespace: Mapped[str] = mapped_column(String(256), default="")
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    payload_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)


class NotificationOutbox(Base):
    """Notifications waiting to be delivered (by n8n from Phase 6 on).

    Written inside the graph's notify node; a separate dispatcher sends them, so a
    slow or failing mail server can never break an investigation.
    """

    __tablename__ = "notification_outbox"

    notification_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    investigation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("investigations.investigation_id"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    payload_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class EventImage(Base):
    """Phase 11: a panel image sent with an event, and what the vision model saw in it.

    status: "pending" (not classified yet), "classified" (the model was confident enough),
    "needs_label" (low confidence or the vision service failed: waiting in the human
    labelling queue) or "labelled" (a person chose the label). A new table, so
    `create_all` adds it to an existing database without a reset.
    """

    __tablename__ = "event_images"

    image_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    event_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("inspection_events.event_id"), nullable=False, index=True
    )
    content_type: Mapped[str] = mapped_column(String(32), default="image/png")
    image_data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    heatmap_png: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    predicted_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    probabilities_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    model_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    label: Mapped[str | None] = mapped_column(String(64), nullable=True)
    labelled_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    labelled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now, index=True)


class RunJob(Base):
    """Phase 13: one graph run (start or resume) waiting for, or done by, a worker.

    With RUN_EXECUTOR=queue the API only inserts these rows; `python -m app.worker` takes
    the oldest `queued` one with `SELECT ... FOR UPDATE SKIP LOCKED`, so several workers
    never take the same job. status: queued -> running -> done (result = the
    investigation's status after the run, "failed" if it failed).
    """

    __tablename__ = "run_jobs"

    job_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    investigation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("investigations.investigation_id"), nullable=False, index=True
    )
    thread_id: Mapped[str] = mapped_column(String(64), nullable=False)
    mode: Mapped[str] = mapped_column(String(16), nullable=False)  # start | resume | continue
    # The graph input: the initial state (None continues a fork's thread), or the resume value.
    payload_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="queued", index=True)
    result: Mapped[str | None] = mapped_column(String(32), nullable=True)
    worker: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utc_now)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AppSetting(Base):
    """Phase 13: a setting changed at runtime and shared by every API pod and worker
    (the model switch: key "default_model")."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str | None] = mapped_column(Text, nullable=True)
