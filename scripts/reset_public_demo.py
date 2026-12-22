"""Phase 14: put the public demo back to a known state (the chart's `demo-reset` CronJob).

1. Waits until no run is queued or running.
2. In one transaction: empties the business, checkpoint and memory tables, seeds the plant.
   Visitors see the old data until it commits. The knowledge graph and SOP index stay.
3. Sends the demo scenarios and two panel images through the API with the key, waits for
   the agents, then approves one ticket and rejects another, so every page has something
   to show and some runs still wait for review.

Refuses to run unless PUBLIC_READ_ONLY=true: it deletes every investigation.
SYNTHETIC DEMO DATA ONLY.
"""

from __future__ import annotations

import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import httpx
from sqlalchemy import func, inspect, select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.models import RunJob
from app.database.seed import PLANT_ID, booth_line, seed_plant
from app.database.session import Base, get_session_factory
from app.services.job_queue import ACTIVE

WAIT_S = 600
KEEP = {"kg_entities", "kg_relations"}  # built from the SOPs by the init Job
LANGGRAPH = {"checkpoints", "checkpoint_blobs", "checkpoint_writes", "store", "store_vectors"}
# (scenario, what the reviewer does if it waits for review). Two are sent twice: the first
# is only monitored, the second reaches the recurrence threshold and recalls the first.
SCENARIOS = (
    ("booth08_minor", None),
    ("booth03_orange_peel", "approved"),
    ("booth07_dust", None),
    ("booth07_dust", "rejected"),
    ("line02_fisheye", None),
    ("line02_fisheye", None),
)
IMAGES = (("BOOTH-06", "color_mismatch"), ("BOOTH-09", "no_defect"))


def clear(session: Session) -> None:
    """Empty every table that runs write to, then seed. The caller commits."""
    present = set(inspect(session.connection()).get_table_names())
    tables = sorted(((set(Base.metadata.tables) - KEEP) | LANGGRAPH) & present)
    # Ids go on counting (no RESTART IDENTITY): the API Pods follow steps by id.
    session.execute(text(f"TRUNCATE {', '.join(tables)}"))
    seed_plant(session)


def wait_for(what: str, done: Any) -> None:
    deadline = time.monotonic() + WAIT_S
    while not done():
        if time.monotonic() > deadline:
            sys.exit(f"Gave up after {WAIT_S} s waiting for {what}")
        time.sleep(2)


def _idle() -> bool:
    with get_session_factory()() as session:
        return not session.scalar(select(func.count()).select_from(RunJob).where(RunJob.status.in_(ACTIVE)))


def main() -> None:
    settings = get_settings()
    if not settings.public_read_only:
        sys.exit("PUBLIC_READ_ONLY is not true: this is not the public demo, nothing was deleted.")
    wait_for("running investigations", _idle)
    with get_session_factory()() as session:
        clear(session)
        session.commit()
    print("Demo data reset")

    api = httpx.Client(
        base_url=settings.paintops_api_base, headers={"X-PaintOps-Key": settings.paintops_api_key}, timeout=120
    )

    def post(path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
        response = api.post(path, json=body)
        response.raise_for_status()
        return response.json()

    def finish(investigation_id: str) -> str:
        """Wait for the run; returns the investigation's status."""

        def status() -> str:
            return api.get(f"/api/investigations/{investigation_id}").raise_for_status().json()["status"]

        wait_for(investigation_id, lambda: _idle() and status() != "processing")
        return status()

    # One at a time: a finished case is in the agents' memory before the next one starts.
    for name, decision in SCENARIOS:
        run = post(f"/api/scenarios/{name}")["investigation_id"]
        status = finish(run)
        if decision and status == "awaiting_approval":
            post(
                f"/api/investigations/{run}/decision",
                {"decision": decision, "reviewer": "Demo reviewer", "comment": "Decided by the demo reset job."},
            )
            status = finish(run)
        print(f"{name}: {status}")

    stamp = datetime.now(UTC)
    for i, (booth, label) in enumerate(IMAGES):
        sample = httpx.get(f"{settings.vision_url}/sample", params={"defect": label, "seed": i}, timeout=30)
        sample.raise_for_status()
        run = post(
            "/api/events",
            {
                "event_id": f"QC-IMG-{stamp:%Y%m%d%H%M%S}-{i}",
                "timestamp": stamp.isoformat(),
                "plant_id": PLANT_ID,
                "production_line": booth_line(booth),
                "booth_id": booth,
                "body_id": f"CAR-IMG-{i}",
                "image": sample.json()["image"],
                "source": "demo_reset",
            },
        )["investigation_id"]
        print(f"image {label}: {finish(run)}")


if __name__ == "__main__":
    main()
