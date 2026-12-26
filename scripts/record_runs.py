"""Record real demo runs for the web UI's "Recorded run" (web/public/runs/*.json).

    .venv/Scripts/python.exe scripts/record_runs.py [scenario ...]

Every scenario runs once in DEMO_MODE on a fresh, temporary database. When a run pauses for a
person, the database and the checkpoints are copied, and each decision is recorded from its own
copy. So "approve", "reject" and "revise" are real continuations of the same paused run.
Run it again after a change to the graph, the specialists or the scenarios.
"""

from __future__ import annotations

import base64
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "public" / "runs"
REVIEWER = "The reviewer"
COMMENT = "Please check the spray nozzle first."

WORK = Path(tempfile.mkdtemp(prefix="paintops-record-"))
LIVE = WORK / "live"
LIVE.mkdir()
os.environ.update(
    DEMO_MODE="true",
    EQUIPMENT_MODE="local",
    PUBLIC_READ_ONLY="false",
    DATABASE_URL=f"sqlite:///{(LIVE / 'app.db').as_posix()}",
    CHECKPOINT_DB_PATH=str(LIVE / "checkpoints.db"),
    LANGFUSE_PUBLIC_KEY="",
    LANGFUSE_SECRET_KEY="",
)
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.database import session as db  # noqa: E402
from app.main import app  # noqa: E402
from app.services import vision  # noqa: E402
from app.services.scenarios import SCENARIOS  # noqa: E402
from vision.service import app as vision_app  # noqa: E402

# The real vision model, in this process: no second server is needed.
vision.vision_client = lambda: TestClient(vision_app, base_url="http://vision")


def close_database() -> None:
    """Release the SQLite file, so that it can be copied and replaced."""
    db.reset_engine()


def snapshot(name: str) -> None:
    close_database()
    shutil.copytree(LIVE, WORK / name)


def restore(name: str) -> None:
    close_database()
    shutil.rmtree(LIVE)
    shutil.copytree(WORK / name, LIVE)


def read(client: TestClient, investigation: str, after: int = 0) -> dict:
    """The state the page shows, and the steps stored after `after`."""
    base = f"/api/investigations/{investigation}"
    steps = client.get(f"{base}/steps").json()
    detail = client.get(base).json()
    if after:
        detail["image"] = None  # the page keeps the one from the start: a decision does not change it
    if image := detail["image"]:  # there is no API behind a recording, so it holds the pictures
        for key in ("image_url", "heatmap_url"):
            image[key] = "data:image/png;base64," + base64.b64encode(client.get(image[key]).content).decode()
    return {
        "steps": [slim(s) for s in steps if s["seq"] > after],
        "detail": detail,
        "agent": client.get(f"{base}/agent").json(),
    }


def slim(step: dict) -> dict:
    """The pause repeats the whole draft, which the step before it already holds."""
    if step["kind"] == "interrupt":
        step["payload"] = {"interrupts": [{"value": {"type": i["value"]["type"]}} for i in step["payload"]["interrupts"]]}
    return step


def run_scenario(name: str) -> dict:
    headers = {"X-PaintOps-Key": get_settings().paintops_api_key}
    with TestClient(app) as client:
        investigation = client.post(f"/api/scenarios/{name}", headers=headers).json()["investigation_id"]
        deadline = time.time() + 60
        while not any(s["kind"] in ("run_finished", "run_failed") for s in client.get(f"/api/investigations/{investigation}/steps").json()):
            if time.time() > deadline:
                raise TimeoutError(name)
            time.sleep(0.1)
        graph = client.get("/api/graph").json()
        start = read(client, investigation)
    return {"scenario": name, "graph": graph, "start": start, "after": {}}


def decide(investigation: str, decision: str, after: int) -> dict:
    with TestClient(app) as client:
        reply = client.post(
            f"/api/investigations/{investigation}/decision",
            json={"decision": decision, "reviewer": REVIEWER, "comment": COMMENT if decision == "revise" else None},
        )
        reply.raise_for_status()
        return read(client, investigation, after)


def record(name: str) -> dict:
    out = run_scenario(name)
    detail = out["start"]["detail"]
    if detail["status"] != "awaiting_approval":
        return out
    investigation = detail["investigation_id"]

    def branch(path: str, seen: int, revisions: int) -> None:
        """Record every decision that is possible at this pause. `path` names it: "", "revise", "revise/revise"."""
        here = f"pause-{len(path)}"
        snapshot(here)
        for decision in ("approved", "rejected", "revise") if revisions < 2 else ("approved", "rejected"):
            restore(here)
            key = f"{path}/{decision}".lstrip("/")
            out["after"][key] = decide(investigation, decision, seen)
            if decision == "revise":
                branch(key, out["after"][key]["steps"][-1]["seq"], revisions + 1)

    branch("", out["start"]["steps"][-1]["seq"], 0)
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    empty = WORK / "empty"
    shutil.copytree(LIVE, empty)
    for name in sys.argv[1:] or SCENARIOS:
        restore("empty")
        for old in WORK.glob("pause-*"):
            shutil.rmtree(old)
        data = record(name)
        path = OUT / f"{name}.json"
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{name}: {data['start']['detail']['status']}, {len(data['start']['steps'])} steps, "
              f"{len(data['after'])} decisions, {path.stat().st_size // 1024} KB")
    close_database()
    shutil.rmtree(WORK, ignore_errors=True)


if __name__ == "__main__":
    main()
