"""Phase 10 API tests: fork from a checkpoint, compare, draft edits, memory endpoints."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.database.seed import WINDOW_END

from tests.test_api import KEY, client, follow, post_and_wait  # noqa: F401  (fixture)


def _booth03(n: int) -> dict:
    return {
        "event_id": f"QC-TT-{n}",
        "timestamp": WINDOW_END.isoformat() + "Z",
        "plant_id": "PLANT-01",
        "production_line": "PAINT-LINE-01",
        "booth_id": "BOOTH-03",
        "body_id": f"CAR-TT-{n}",
        "defect_type": "orange_peel",
        "model_confidence": 0.93,
        "telemetry": {},
        "source": "synthetic_cv_inspection",
    }


@pytest.fixture
def seeded(client: TestClient) -> TestClient:  # noqa: F811
    from app.database.seed import seed_plant
    from app.database.session import get_session_factory

    session = get_session_factory()()
    try:
        seed_plant(session)
        session.commit()
    finally:
        session.close()
    return client


def _checkpoint_before(client: TestClient, inv: str, node: str) -> dict:  # noqa: F811
    history = client.get(f"/api/investigations/{inv}/history", params={"summary": True}).json()
    assert all("values" not in h and "summary" in h for h in history)
    return next(h for h in history if h["next"] == [node])


def test_fork_from_before_the_plan_with_an_edited_event(seeded: TestClient) -> None:
    original = post_and_wait(seeded, _booth03(1))["investigation_id"]
    before = seeded.get(f"/api/investigations/{original}").json()
    assert before["status"] == "awaiting_approval"

    cp = _checkpoint_before(seeded, original, "plan_investigation")
    r = seeded.post(
        f"/api/investigations/{original}/fork",
        json={"checkpoint_id": cp["checkpoint_id"], "edits": {"event": {"defect_type": "color_mismatch"}, "recurrence_count": 1}},
    )
    assert r.status_code == 202, r.text
    fork = r.json()
    assert fork["fork_of"] == original and fork["as_node"] == "recall_memory"
    follow(seeded, fork["investigation_id"])

    detail = seeded.get(f"/api/investigations/{fork['investigation_id']}").json()
    assert detail["fork_of"] == original and detail["fork_edits"]["recurrence_count"] == 1
    assert {f["specialist"] for f in detail["findings"]} == {"environment", "process"}  # color_mismatch map
    agent = seeded.get(f"/api/investigations/{fork['investigation_id']}/agent").json()
    assert agent["event"]["defect_type"] == "color_mismatch" and agent["fork_of"] == original
    assert agent["route"] == "monitor"

    # The original is untouched and lists its fork; forks stay out of the plant lists.
    after = seeded.get(f"/api/investigations/{original}").json()
    assert after["status"] == "awaiting_approval" and after["severity"] == before["severity"]
    assert [f["investigation_id"] for f in after["forks"]] == [fork["investigation_id"]]
    listed = [i["investigation_id"] for i in seeded.get("/api/investigations").json()]
    assert fork["investigation_id"] not in listed
    assert seeded.get("/api/stats").json()["investigations_total"] == 1


def test_fork_at_the_review_cannot_be_approved(seeded: TestClient) -> None:
    original = post_and_wait(seeded, _booth03(2))["investigation_id"]
    cp = _checkpoint_before(seeded, original, "human_review")
    fork = seeded.post(f"/api/investigations/{original}/fork", json={"checkpoint_id": cp["checkpoint_id"]}).json()
    follow(seeded, fork["investigation_id"])
    detail = seeded.get(f"/api/investigations/{fork['investigation_id']}").json()
    assert detail["status"] == "awaiting_approval" and detail["ticket_draft"]["title"]

    r = seeded.post(f"/api/investigations/{fork['investigation_id']}/decision", json={"decision": "approved", "reviewer": "qm"})
    assert r.status_code == 409 and "fork" in r.json()["detail"]


def test_fork_refuses_bad_requests(seeded: TestClient) -> None:
    original = post_and_wait(seeded, _booth03(3))["investigation_id"]
    cp = _checkpoint_before(seeded, original, "plan_investigation")
    url = f"/api/investigations/{original}/fork"
    assert seeded.post(url, json={"checkpoint_id": "nope"}).status_code == 404
    assert seeded.post(url, json={"checkpoint_id": cp["checkpoint_id"], "edits": {"severity": "low"}}).status_code == 409
    bad_event = {"checkpoint_id": cp["checkpoint_id"], "edits": {"event": {"defect_type": "rust"}}}
    assert seeded.post(url, json=bad_event).status_code == 409
    input_cp = seeded.get(f"/api/investigations/{original}/history", params={"summary": True}).json()[-1]
    assert seeded.post(url, json={"checkpoint_id": input_cp["checkpoint_id"]}).status_code == 409


def test_decision_with_draft_edits_and_memory_endpoints(seeded: TestClient) -> None:
    inv = post_and_wait(seeded, _booth03(4))["investigation_id"]
    bad = seeded.post(
        f"/api/investigations/{inv}/decision",
        json={"decision": "rejected", "reviewer": "qm", "ticket_draft": {"title": "x"}},
    )
    assert bad.status_code == 422
    r = seeded.post(
        f"/api/investigations/{inv}/decision",
        json={"decision": "approved", "reviewer": "qm", "ticket_draft": {"title": "Edited title", "priority": "critical"}},
    )
    assert r.status_code == 200 and r.json()["message"].startswith("Approved as edited")
    ticket = seeded.get(f"/api/investigations/{inv}").json()["ticket"]
    assert ticket["title"] == "Edited title" and ticket["priority"] == "critical"

    cases = seeded.get("/api/memory/cases", params={"q": "orange peel at BOOTH-03"}).json()
    assert cases[0]["key"] == inv and cases[0]["outcome"] == "approved"
    issues = seeded.get("/api/memory/known-issues/BOOTH-03").json()
    assert issues[0]["approved"] == 1

    second = post_and_wait(seeded, _booth03(5))["investigation_id"]
    agent = seeded.get(f"/api/investigations/{second}/agent").json()
    assert agent["memories"]["similar_cases"][0]["investigation_id"] == inv
    assert "history" in agent["plan"]["added"]
    assert agent["critique"]["pass"] == 1
