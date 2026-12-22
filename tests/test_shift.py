"""Phase 15: the scripted part of the shift scenario, in this process."""

from __future__ import annotations

import base64

from fastapi.testclient import TestClient

from scripts.run_shift import Shift
from vision.generate import render_png

from tests.test_api import KEY, client  # noqa: F401  (fixture)
from tests.test_vision import vision_in_process  # noqa: F401  (fixture)


def test_the_scripted_shift_passes_every_check(client: TestClient, vision_in_process: None) -> None:  # noqa: F811
    client.headers.update(KEY)

    def send(event: dict) -> dict:  # n8n's webhook posts the same event to the same route
        return client.post("/api/events", json=event).raise_for_status().json()

    shift = Shift(client, send, lambda panel, seed: base64.b64encode(render_png(panel, seed)).decode())
    shift.play()
    assert shift.failed == []
    assert len(shift.ids) == 8
