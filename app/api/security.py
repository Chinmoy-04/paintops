"""Shared-secret check for ingest and n8n-facing routes."""

from __future__ import annotations

import secrets

from fastapi import HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader

from app.config import get_settings

_header = APIKeyHeader(name="X-PaintOps-Key", auto_error=False)


def _valid(key: str | None) -> bool:
    return bool(key) and secrets.compare_digest(key.encode(), get_settings().paintops_api_key.encode())


def require_api_key(key: str | None = Security(_header)) -> None:
    """Reject the request with 401 unless X-PaintOps-Key matches PAINTOPS_API_KEY."""
    if not _valid(key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid X-PaintOps-Key header.",
        )


async def refuse_public_writes(request: Request) -> None:
    """Phase 14: with PUBLIC_READ_ONLY=true, only requests with the key may change anything.

    A dependency of the whole app, so a route added later is covered too. The UI hides its
    write controls, but this is what enforces it: anyone can call the API directly.
    """
    if (
        get_settings().public_read_only
        and request.method not in ("GET", "HEAD", "OPTIONS")
        and not _valid(request.headers.get("X-PaintOps-Key"))
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This public demo is read-only.")
