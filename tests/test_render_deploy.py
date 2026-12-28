"""The small public API (deploy/render/): Neon's address, and the ONNX search models' maths."""

from __future__ import annotations

import numpy as np
import pytest

from app.config import Settings
from app.rag.onnx_models import mean_pool


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_a_hosted_postgres_address_uses_psycopg(scheme: str) -> None:
    url = Settings(database_url=f"{scheme}://u:p@ep-x.eu-central-1.aws.neon.tech/db?sslmode=require").database_url
    assert url == "postgresql+psycopg://u:p@ep-x.eu-central-1.aws.neon.tech/db?sslmode=require"


def test_a_sqlite_address_is_kept() -> None:
    assert Settings(database_url="sqlite:///./x.db").database_url == "sqlite:///./x.db"


def test_mean_pool_ignores_padding_and_returns_length_one() -> None:
    tokens = np.array([[[3.0, 0.0], [3.0, 8.0], [99.0, 99.0]]], dtype=np.float32)
    assert mean_pool(tokens, np.array([[1, 1, 0]])).tolist() == [pytest.approx([0.6, 0.8])]
