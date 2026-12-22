"""Phase 14: the public demo refuses writes, and the reset job's delete."""

from __future__ import annotations

from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.config import get_settings
from app.database.models import Booth, InspectionEvent, Investigation, KgEntity, RunJob
from app.main import app
from tests.conftest import PG_TEST_URL


@pytest.fixture
def public(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PUBLIC_READ_ONLY", "true")
    monkeypatch.setenv("PAINTOPS_API_KEY", "a-real-key")
    get_settings.cache_clear()


def _writes() -> list[tuple[str, str]]:
    return [
        (method.upper(), path)
        for path, operations in app.openapi()["paths"].items()
        for method in operations
        if method not in ("get", "head", "options")
    ]


def test_every_write_is_refused(public: None) -> None:
    writes = _writes()
    assert ("POST", "/api/investigations/{investigation_id}/decision") in writes
    with TestClient(app) as client:
        for method, path in writes:
            for headers in ({}, {"X-PaintOps-Key": "wrong"}):
                response = client.request(method, path, json={}, headers=headers)
                assert response.status_code == 403, (method, path, response.text)


def test_reads_work_and_health_says_read_only(public: None) -> None:
    with TestClient(app) as client:
        assert client.get("/health").json()["read_only"] is True
        assert client.get("/api/stats").status_code == 200


def test_the_key_still_writes(public: None) -> None:
    with TestClient(app) as client:
        response = client.post("/api/scenarios/unknown", headers={"X-PaintOps-Key": "a-real-key"})
        assert response.status_code == 404  # past the guard: the route itself answered


def test_off_by_default() -> None:
    with TestClient(app) as client:
        assert client.get("/health").json()["read_only"] is False
        assert client.post("/api/investigations/none/decision", json={"decision": "approved", "reviewer": "x"}).status_code == 404


def test_reset_refuses_outside_the_public_demo() -> None:
    from scripts import reset_public_demo

    with pytest.raises(SystemExit, match="nothing was deleted"):
        reset_public_demo.main()


@pytest.mark.skipif(not PG_TEST_URL, reason="TRUNCATE is Postgres only")
def test_clear_empties_runs_and_seeds_the_plant(db_session) -> None:
    from scripts.reset_public_demo import clear

    event = InspectionEvent(
        event_id="ev", timestamp=datetime(2026, 1, 1), plant_id="PLANT-01", production_line="LINE-01",
        booth_id="BOOTH-03", body_id="b", defect_type="dust", model_confidence=0.9,
    )
    db_session.add(Investigation(investigation_id="i", thread_id="t", event=event))
    db_session.flush()  # the job's foreign key needs the investigation first
    db_session.add(RunJob(investigation_id="i", thread_id="t", mode="start"))
    db_session.add(KgEntity(entity_id="e", kind="defect", label="old"))
    db_session.commit()
    clear(db_session)
    db_session.commit()
    count = lambda model: db_session.scalar(select(func.count()).select_from(model))
    assert count(RunJob) == count(Investigation) == 0
    assert count(Booth) == 9
    assert db_session.get(KgEntity, "e") is None
    assert count(KgEntity) > 50  # rebuilt by the seed
