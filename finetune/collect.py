"""Collect investigations for the fine-tuning dataset (Phase 12) through the normal API.

Sends synthetic events to a running stack in demo mode, waits for each investigation,
and approves the ones that pause for review through the normal decision endpoint, as
the reviewer "dataset-collector (scripted)". Nothing here bypasses the API: events,
memory, the critic and tickets all work as they do for a person. The approvals are
scripted only so that a few hundred investigations can be collected; the data card
(finetune/DATA_CARD.md) says so.

    docker compose up -d              # demo mode (the default)
    python -m finetune.collect --events 160

Events are spread over the seeded 48-hour window, across the 9 booths and 6 defects,
with occasional bursts at one booth so that recurrences and action_required routes are
in the data. `--process-events N` adds N events at the booths that get a new material
batch during the window (BOOTH-05's low-viscosity basecoat), two thirds while it runs and
one third in the 6 hours before it starts: with random events alone only 6% of the process
findings had a cause, and the first adapters learnt that it never has one. Events close to an evaluation case (same booth, within 30 minutes of its
time) are never sent, so the evaluation suite stays unseen.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx

from app.database.seed import PLANT_ID, SEED, WINDOW_END, WINDOW_HOURS, all_booths, booth_line, generate_batches, generate_telemetry
from app.schemas.event import DEFECT_TYPES

ROOT = Path(__file__).resolve().parent.parent
EVAL_CASES = ROOT / "evaluation" / "test_cases.json"
REVIEWER = "dataset-collector (scripted)"
EVAL_GUARD = timedelta(minutes=30)
TERMINAL = {"approved", "rejected", "monitored", "invalid", "no_defect"}


def eval_times() -> dict[str, list[datetime]]:
    """Booth -> event times used by the evaluation suite (kept out of the dataset)."""
    cases = json.loads(EVAL_CASES.read_text(encoding="utf-8"))["cases"]
    out: dict[str, list[datetime]] = {}
    for case in cases:
        out.setdefault(case["booth_id"], []).append(WINDOW_END - timedelta(minutes=case["minutes_before_end"]))
    return out


def plan_events(n: int, seed: int, process_events: int = 0) -> list[dict[str, Any]]:
    """n synthetic events (some in bursts), plus `process_events` around new material
    batches; none near an evaluation case."""
    rng = random.Random(seed)
    readings: dict[str, list[Any]] = {}
    for r in generate_telemetry(random.Random(SEED)):  # the same telemetry the stack seeds
        readings.setdefault(r.booth_id, []).append(r)
    booths = [b for b, _, _ in all_booths()]
    guard = eval_times()

    def near_eval(booth: str, ts: datetime) -> bool:
        return any(abs(ts - t) <= EVAL_GUARD for t in guard.get(booth, []))

    def telemetry(booth: str, ts: datetime) -> dict[str, float]:
        last = [r for r in readings[booth] if r.ts <= ts][-1]
        return {"booth_temperature_c": last.temperature_c, "humidity_pct": last.humidity_pct, "airflow_m_s": last.airflow_m_s}

    events: list[dict[str, Any]] = []

    def add(booth: str, defect: str, ts: datetime, prefix: str = "") -> None:
        tag = f"{prefix}{len(events):04d}"
        events.append({
            "event_id": f"QC-FT-{seed}-{tag}",
            "timestamp": ts.isoformat() + "Z",
            "plant_id": PLANT_ID,
            "production_line": booth_line(booth),
            "booth_id": booth,
            "body_id": f"CAR-FT-{seed}-{tag}",
            "defect_type": defect,
            "model_confidence": round(rng.uniform(0.55, 0.99), 2),
            "telemetry": telemetry(booth, ts),
            "source": "finetune_collector",
        })

    while len(events) < n:
        booth, defect = rng.choice(booths), rng.choice(DEFECT_TYPES)
        # Minutes before the end of the window; the last 6 hours (the drift) are drawn more often.
        minutes = rng.randint(1, 6 * 60) if rng.random() < 0.5 else rng.randint(1, (WINDOW_HOURS - 1) * 60)
        burst = rng.choice([1, 1, 1, 2, 3])
        for k in range(burst):
            ts = WINDOW_END - timedelta(minutes=minutes + 12 * k)
            if near_eval(booth, ts) or len(events) >= n:
                continue
            add(booth, defect, ts)

    # Batches that start inside the window (the others started days before it).
    new_batches = [b for b in generate_batches() if b["started_at"] > WINDOW_END - timedelta(hours=WINDOW_HOURS)]
    total = n + process_events
    while new_batches and len(events) < total:
        batch = rng.choice(new_batches)
        running = (WINDOW_END - batch["started_at"]).total_seconds() // 60
        if rng.random() < 2 / 3:  # while the batch runs
            ts = WINDOW_END - timedelta(minutes=rng.randint(1, int(running) - 1))
        else:  # in the 6 hours before it starts
            ts = batch["started_at"] - timedelta(minutes=rng.randint(1, 6 * 60))
        if not near_eval(batch["booth_id"], ts):
            add(batch["booth_id"], rng.choice(DEFECT_TYPES), ts, prefix="P")
    return events


def wait_for(client: httpx.Client, investigation_id: str, timeout: float = 120.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        detail = client.get(f"/api/investigations/{investigation_id}").raise_for_status().json()
        if detail["status"] in TERMINAL or detail["status"] == "awaiting_approval":
            return detail
        time.sleep(0.5)
    raise TimeoutError(f"investigation {investigation_id} still running after {timeout} s")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--events", type=int, default=160)
    parser.add_argument("--seed", type=int, default=12)
    parser.add_argument("--process-events", type=int, default=0)
    parser.add_argument("--api", default=os.environ.get("PAINTOPS_API_URL", "http://localhost:8000"))
    args = parser.parse_args()

    key = os.environ.get("PAINTOPS_API_KEY", "paintops-dev-key")
    outcomes: dict[str, int] = {}
    with httpx.Client(base_url=args.api, headers={"X-PaintOps-Key": key}, timeout=180) as client:
        for n, event in enumerate(plan_events(args.events, args.seed, args.process_events), start=1):
            accepted = client.post("/api/events", json=event).raise_for_status().json()
            detail = wait_for(client, accepted["investigation_id"])
            if detail["status"] == "awaiting_approval":
                detail = client.post(
                    f"/api/investigations/{accepted['investigation_id']}/decision",
                    json={"decision": "approved", "reviewer": REVIEWER, "comment": "Scripted approval for the Phase 12 dataset."},
                ).raise_for_status().json()
            outcomes[detail["status"]] = outcomes.get(detail["status"], 0) + 1
            print(f"{n:4d} {event['booth_id']} {event['defect_type']:<16} {event['timestamp']} -> {detail['status']}", flush=True)
    print(json.dumps(outcomes, indent=2))


if __name__ == "__main__":
    main()
