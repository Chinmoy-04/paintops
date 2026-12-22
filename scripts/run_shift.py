"""Phase 15: one whole shift on the running Compose stack, checked at every step.

    docker compose up -d          # fresh volumes give the documented outcomes
    python scripts/run_shift.py

1. Defects arrive (scenarios and the n8n webhook), and camera images are classified.
2. The agents investigate, with memory and the critic.
3. The reviewer rejects, asks for a revision, approves, and labels an unsure image.
4. The n8n line simulator runs until one event of its own is investigated.
5. The shift is checked from outside: every email in Mailpit, every trace in Langfuse,
   the run counts in Prometheus, both Grafana dashboards.

Exits 1 if any check fails. It adds investigations and deletes nothing.
SYNTHETIC DEMO DATA ONLY.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parent.parent
API = "http://localhost:8000"
VISION = "http://localhost:8002"
WEBHOOK = "http://localhost:5678/webhook/paintops-event"
MAILPIT = "http://localhost:8025"
LANGFUSE = "http://localhost:3000"
PROMETHEUS = "http://localhost:9190"
GRAFANA = "http://localhost:3001"
SIMULATOR = "PaintOpsLineSim1"
REVIEWER = "Shift lead"


class Shift:
    """Drives the API the way the line, the camera and a reviewer do."""

    def __init__(self, api: Any, send: Callable[[dict[str, Any]], dict[str, Any]], sample: Callable[[str, int], str]):
        self.api = api
        self.send = send  # one inspection event -> the API's answer (through n8n in the real run)
        self.sample = sample  # (class, seed) -> base64 panel image
        self.stamp = datetime.now(UTC)
        self.ids: list[str] = []
        self.failed: list[str] = []

    def check(self, what: str, ok: bool, detail: Any = "") -> None:
        print(f"  {'ok  ' if ok else 'FAIL'}  {what}{f': {detail}' if detail != '' else ''}", flush=True)
        if not ok:
            self.failed.append(what)

    def _json(self, response: Any) -> Any:
        response.raise_for_status()
        return response.json()

    def finish(self, accepted: dict[str, Any]) -> dict[str, Any]:
        """Wait for the run (its stream closes when it ends or pauses); the investigation."""
        run = accepted["investigation_id"]
        if run not in self.ids:
            self.ids.append(run)
        self.api.get(f"/api/investigations/{run}/stream").raise_for_status()
        return self.detail(run)

    def detail(self, run: str) -> dict[str, Any]:
        return self._json(self.api.get(f"/api/investigations/{run}"))

    def step(self, run: str, node: str) -> dict[str, Any]:
        """The payload of the last finished step of a top-level node ({} if it never ran)."""
        steps = self._json(self.api.get(f"/api/investigations/{run}/steps"))
        found = [s["payload"] for s in steps if s["node"] == node and s["kind"] == "node"]
        return found[-1] if found else {}

    def scenario(self, name: str) -> dict[str, Any]:
        return self.finish(self._json(self.api.post(f"/api/scenarios/{name}")))

    def decide(self, run: str, decision: str, comment: str) -> dict[str, Any]:
        self._json(
            self.api.post(
                f"/api/investigations/{run}/decision",
                json={"decision": decision, "reviewer": REVIEWER, "comment": comment},
            )
        )
        return self.detail(run)

    def event(self, n: str, booth: int, **fields: Any) -> dict[str, Any]:
        return {
            "event_id": f"QC-SHIFT-{self.stamp:%Y%m%d%H%M%S}-{n}",
            "timestamp": self.stamp.isoformat(),
            "plant_id": "PLANT-01",
            "production_line": f"PAINT-LINE-0{(booth + 2) // 3}",
            "booth_id": f"BOOTH-0{booth}",
            "body_id": f"CAR-SHIFT-{n}",
            "source": "shift",
            **fields,
        }

    def image(self, n: str, booth: int, panel: str, seed: int) -> dict[str, Any]:
        event = self.event(n, booth, image=self.sample(panel, seed))
        return self.finish(self._json(self.api.post("/api/events", json=event)))

    def play(self) -> None:
        """The scripted part. Expected outcomes hold on a freshly seeded plant."""
        print("06:00  One runs/sags defect arrives through the n8n webhook (BOOTH-01)")
        run = self.finish(self.send(self.event("WEBHOOK", 1, defect_type="runs_sags", model_confidence=0.65, telemetry={})))
        self.check("one minor defect is only monitored", run["status"] == "monitored", run["status"])

        print("07:10  Orange peel keeps coming back in BOOTH-03")
        first = self.scenario("booth03_orange_peel")
        run_id = first["investigation_id"]
        self.check("waits for a person", first["status"] == "awaiting_approval", first["status"])
        self.check("specialists reported", len(first["findings"]) >= 3, [f["specialist"] for f in first["findings"]])
        self.check("the draft cites SOPs", bool(first["sop_references"]))
        self.check("the critic reviewed it", bool(self.step(run_id, "critique")))
        self.check("no ticket before approval", first["ticket"] is None)
        revised = self.decide(run_id, "revise", "Add a humidity check to the actions")
        self.check("sent back for a revision", revised["status"] == "awaiting_approval" and revised["revision_count"] == 1)
        approved = self.decide(run_id, "approved", "Clean the nozzles before the next basecoat change")
        self.check("approved: one ticket", approved["status"] == "approved" and bool(approved["ticket"]),
                   (approved["ticket"] or {}).get("ticket_id"))

        print("08:30  Dust in BOOTH-07, twice")
        dust = self.scenario("booth07_dust")
        self.check("the first is monitored", dust["status"] == "monitored", dust["status"])
        again = self.scenario("booth07_dust")
        self.check("the second waits for a person", again["status"] == "awaiting_approval", again["status"])
        self.recalls(again, dust["investigation_id"])
        rejected = self.decide(again["investigation_id"], "rejected", "The filter is changed at the end of this shift")
        self.check("rejected: no ticket", rejected["status"] == "rejected" and rejected["ticket"] is None)

        print("10:00  Three camera images")
        clean = self.image("IMG1", 9, "no_defect", 0)
        self.check("a clean panel closes the case", clean["status"] == "no_defect", clean["status"])
        colour = self.image("IMG2", 6, "color_mismatch", 1)
        self.check("a colour mismatch is recognised", colour["event"]["defect_type"] == "color_mismatch",
                   colour["event"]["defect_type"])
        # The model takes this clean panel for dust at 0.67, below the 0.9 threshold.
        unsure = self.image("IMG3", 4, "no_defect", 33)
        self.check("an unsure image waits for a label", unsure["status"] == "awaiting_label", unsure["status"])
        if unsure["status"] == "awaiting_label":
            label = {"label": "no_defect", "labeller": REVIEWER}
            self._json(self.api.post(f"/api/investigations/{unsure['investigation_id']}/label", json=label))
        labelled = self.detail(unsure["investigation_id"])
        self.check("the person's label closes the case", labelled["status"] == "no_defect", labelled["status"])

        print("11:40  Orange peel is back in BOOTH-03")
        repeat = self.scenario("booth03_orange_peel")
        self.recalls(repeat, run_id)
        self.check("left for the next shift", repeat["status"] == "awaiting_approval", repeat["status"])

    def recalls(self, run: dict[str, Any], past: str) -> None:
        memories = self.step(run["investigation_id"], "recall_memory").get("memories") or {}
        cases = {c["investigation_id"]: c for c in memories.get("similar_cases") or []}
        case = cases.get(past, {})
        self.check("memory recalls the earlier case", past in cases, case.get("review_comment") or case.get("outcome", ""))


def wait_for(done: Callable[[], bool], seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while not done():
        if time.monotonic() > deadline:
            return False
        time.sleep(3)
    return True


def n8n(*args: str) -> None:
    """n8n's own command line in its container (COMPOSE_PROJECT_NAME picks another stack)."""
    subprocess.run(["docker", "compose", "exec", "-T", "n8n", "n8n", *args], cwd=ROOT, check=True, capture_output=True)


def run_simulator(shift: Shift) -> None:
    print("12:00  The line simulator runs (n8n, one event every 2 minutes)")

    def new() -> list[str]:
        rows = shift.api.get("/api/investigations").raise_for_status().json()
        return [r["investigation_id"] for r in rows if r["investigation_id"] not in shift.ids]

    before = set(new())  # from earlier use of the stack
    n8n("publish:workflow", f"--id={SIMULATOR}")
    try:
        arrived = wait_for(lambda: bool(set(new()) - before), 200)
    finally:
        n8n("unpublish:workflow", f"--id={SIMULATOR}")
    shift.check("the simulator sent an event", arrived)
    for run in set(new()) - before:
        done = shift.finish({"investigation_id": run})
        shift.check("and it was handled", done["status"] not in {"processing", "failed"},
                    f"{done['event']['booth_id']} {done['event']['defect_type']} -> {done['status']}")


def check_outside(shift: Shift, http: httpx.Client, started: float) -> None:
    """What the shift left in the systems around PaintOps."""
    print("14:00  End of shift: emails, traces, dashboards")

    def sent() -> list[dict[str, Any]]:
        rows = shift.api.get("/api/notifications", params={"status": "sent", "limit": 100}).raise_for_status().json()
        return [r for r in rows if r["investigation_id"] in shift.ids]

    def waiting() -> bool:
        rows = shift.api.get("/api/notifications", params={"status": "pending", "limit": 100}).raise_for_status().json()
        return any(r["investigation_id"] in shift.ids for r in rows)

    shift.check("n8n sent every notification", wait_for(lambda: not waiting(), 120), len(sent()))
    subjects = {m["Subject"] for m in http.get(f"{MAILPIT}/api/v1/messages", params={"limit": 200}).json()["messages"]}
    missing = [r["subject"] for r in sent() if r["subject"] not in subjects]
    shift.check("each one is in Mailpit", bool(sent()) and not missing, missing or "")

    keys = (os.environ.get("LANGFUSE_PUBLIC_KEY", "pk-lf-paintops-dev"),
            os.environ.get("LANGFUSE_SECRET_KEY", "sk-lf-paintops-dev"))
    traces = {run: shift.detail(run)["trace_id"] for run in shift.ids}

    def untraced() -> list[str]:
        # Langfuse v4 has no public endpoint for one trace: ask for its spans.
        def spans(trace: str) -> list[Any]:
            url = f"{LANGFUSE}/api/public/v2/observations"
            return http.get(url, params={"traceId": trace, "limit": 1}, auth=keys).raise_for_status().json()["data"]

        return [run for run, trace in traces.items() if not spans(trace)]

    wait_for(lambda: not untraced(), 90)
    shift.check("every investigation has a trace in Langfuse", not untraced(), f"{len(traces) - len(untraced())}/{len(traces)}")

    def runs() -> float:
        window = int(time.time() - started) + 30
        query = f"sum(max_over_time(paintops_runs_total[{window}s]))"
        result = http.get(f"{PROMETHEUS}/api/v1/query", params={"query": query}).json()["data"]["result"]
        return float(result[0]["value"][1]) if result else 0.0

    wait_for(lambda: runs() >= len(shift.ids), 45)  # scraped every 15 s
    shift.check("Prometheus counted the runs", runs() >= len(shift.ids), int(runs()))
    boards = http.get(f"{GRAFANA}/api/search", params={"type": "dash-db"}).json()
    shift.check("both Grafana dashboards are up", len(boards) >= 2, [b["title"] for b in boards])


def main() -> None:
    started = time.time()
    key = {"X-PaintOps-Key": os.environ.get("PAINTOPS_API_KEY", "paintops-dev-key")}
    with httpx.Client(base_url=API, headers=key, timeout=600) as api, httpx.Client(timeout=60) as http:

        def send(event: dict[str, Any]) -> dict[str, Any]:
            return http.post(WEBHOOK, json=event, headers=key).raise_for_status().json()

        def sample(panel: str, seed: int) -> str:
            return http.get(f"{VISION}/sample", params={"defect": panel, "seed": seed}).raise_for_status().json()["image"]

        shift = Shift(api, send, sample)
        shift.play()
        run_simulator(shift)
        check_outside(shift, http, started)
    minutes, seconds = divmod(int(time.time() - started), 60)
    print(f"\nShift over in {minutes} min {seconds} s: {len(shift.ids)} investigations, {len(shift.failed)} failed checks")
    if shift.failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
