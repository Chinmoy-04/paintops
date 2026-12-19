"""Shared pytest fixtures."""

from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

# Force demo mode and isolated test DB before app imports mutate settings.
TEST_DB = Path(__file__).resolve().parent / "_test_paintops.db"
# PAINTOPS_TEST_DATABASE_URL (a Postgres URL) runs the suite against Postgres instead,
# for data and checkpoints. CI does this; every table is emptied before each test.
PG_TEST_URL = os.environ.get("PAINTOPS_TEST_DATABASE_URL")
os.environ["DEMO_MODE"] = "true"
os.environ["DATABASE_URL"] = PG_TEST_URL or f"sqlite:///{TEST_DB}"
os.environ["CHECKPOINT_DB_PATH"] = str(
    Path(__file__).resolve().parent / "_test_checkpoints.db"
)

from app.config import get_settings
from app.database.session import Base, get_engine, get_session_factory, init_db, reset_engine


def _empty_postgres() -> None:
    """Drop the business tables and empty LangGraph's checkpoint tables."""
    from sqlalchemy import inspect, text

    from app.database import models  # noqa: F401  (fills Base.metadata)

    engine = get_engine()
    Base.metadata.drop_all(bind=engine)
    # Phase 10: the Store tables too (long-term memory); their migration tables stay.
    checkpoint_tables = {"checkpoints", "checkpoint_blobs", "checkpoint_writes", "store", "store_vectors"}
    present = checkpoint_tables & set(inspect(engine).get_table_names())
    if present:
        with engine.begin() as conn:
            conn.execute(text(f"TRUNCATE {', '.join(sorted(present))}"))
    reset_engine()


@pytest.fixture(autouse=True)
def _fresh_db() -> Generator[None, None, None]:
    """Reset settings cache and recreate a clean SQLite schema per test."""
    get_settings.cache_clear()
    reset_engine()
    if PG_TEST_URL:
        _empty_postgres()
    elif TEST_DB.exists():
        TEST_DB.unlink()
    init_db()
    yield
    reset_engine()
    if TEST_DB.exists():
        TEST_DB.unlink()
    cp = Path(os.environ["CHECKPOINT_DB_PATH"])
    if cp.exists():
        cp.unlink()


@pytest.fixture
def db_session() -> Generator[Session, None, None]:
    session = get_session_factory()()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@pytest.fixture
def sample_event_payload() -> dict:
    return {
        "event_id": "QC-TEST-00001",
        "timestamp": "2026-10-30T09:15:00Z",
        "plant_id": "PLANT-01",
        "production_line": "PAINT-LINE-01",
        "booth_id": "BOOTH-03",
        "body_id": "CAR-008721",
        "defect_type": "orange_peel",
        "model_confidence": 0.94,
        "telemetry": {
            "booth_temperature_c": 24.5,
            "humidity_pct": 72.0,
            "airflow_m_s": 1.8,
        },
        "source": "synthetic_cv_inspection",
    }


@pytest.fixture(scope="session")
def a2a_stack_url() -> Generator[str, None, None]:
    """The MAF equipment agent and the data endpoints, served in this process (Phase 7A)."""
    from agents.equipment_maf.local_stack import local_a2a_stack

    with local_a2a_stack() as url:
        yield url


@pytest.fixture(params=["local", "a2a"])
def equipment_mode(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> str:
    """Run a graph test with the equipment specialist local, then over A2A."""
    if request.param == "a2a":
        monkeypatch.setenv("EQUIPMENT_A2A_URL", request.getfixturevalue("a2a_stack_url"))
    monkeypatch.setenv("EQUIPMENT_MODE", request.param)
    get_settings.cache_clear()
    return request.param
