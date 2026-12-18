"""Structured logs: one JSON object per line on stdout, with investigation_id and trace_id.

    {"ts": "2026-12-18T10:00:00.123Z", "level": "INFO", "logger": "app.services.run_manager",
     "msg": "run finished", "investigation_id": "3f2c…", "trace_id": "3f2c…", "status": "awaiting_approval"}

Find every line of one investigation:   docker compose logs api | grep <investigation id>
Extra fields passed as `logger.info("…", extra={"status": …})` are added to the object.
"""

from __future__ import annotations

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

from app.observability.ids import current_investigation, trace_id_for

# Attributes every LogRecord has; anything else on a record came from `extra=`.
_STANDARD = set(vars(logging.LogRecord("", 0, "", 0, "", (), None))) | {"message", "asctime", "taskName"}


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        investigation_id = getattr(record, "investigation_id", None) or current_investigation.get()
        if investigation_id:
            out["investigation_id"] = investigation_id
            out["trace_id"] = trace_id_for(investigation_id)
        for key, value in vars(record).items():
            if key not in _STANDARD and key not in out:
                out[key] = value
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str)


def setup_logging(level: str = "INFO") -> None:
    """Send every logger, uvicorn's included, through one JSON handler on stdout."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level.upper())
    # uvicorn installs its own text handlers before importing the app; hand its records
    # to the root handler instead, so access and error lines are JSON too.
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(name)
        logger.handlers = []
        logger.propagate = True
