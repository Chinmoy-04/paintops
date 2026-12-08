"""DATABASE_URL decides the checkpointer: Postgres URLs map to a libpq connection string."""

from __future__ import annotations

import pytest

from app.graph.builder import postgres_conninfo


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("postgresql+psycopg://u:p@postgres:5432/paintops", "postgresql://u:p@postgres:5432/paintops"),
        ("postgresql://u:p@localhost/db", "postgresql://u:p@localhost/db"),
        ("postgres://u:p@localhost/db", "postgresql://u:p@localhost/db"),
        ("sqlite:///./data/paintops.db", None),
        ("sqlite:////app/data/paintops.db", None),
    ],
)
def test_postgres_conninfo(url: str, expected: str | None) -> None:
    assert postgres_conninfo(url) == expected
