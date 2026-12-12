"""Run the A2A equipment agent and the PaintOps data endpoints in this process (tests, evaluation).

    with local_a2a_stack() as url:      # e.g. http://127.0.0.1:53412/
        ...                             # EQUIPMENT_A2A_URL points at it meanwhile

Both servers are real uvicorn servers on local ports, in background threads, so the
exchange is real A2A over HTTP. The data endpoints read this process's database (the
evaluation swaps it for every case), which a separate API container could not follow.
Docker Compose runs the real services instead.
"""

from __future__ import annotations

import os
import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

import uvicorn
from fastapi import FastAPI


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@contextmanager
def _serve(app, port: int) -> Iterator[None]:
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 15
    while not server.started:
        if time.monotonic() > deadline or not thread.is_alive():
            raise RuntimeError(f"server on port {port} did not start")
        time.sleep(0.05)
    try:
        yield
    finally:
        server.should_exit = True
        thread.join(timeout=10)


@contextmanager
def local_a2a_stack() -> Iterator[str]:
    from agents.equipment_maf.server import build_app
    from app.api import plant
    from app.config import get_settings

    data_api = FastAPI()
    data_api.include_router(plant.router)
    api_port, agent_port = _free_port(), _free_port()
    agent_url = f"http://127.0.0.1:{agent_port}/"

    saved = {k: os.environ.get(k) for k in ("PAINTOPS_API_BASE", "PAINTOPS_API_KEY", "EQUIPMENT_A2A_URL")}
    os.environ["PAINTOPS_API_BASE"] = f"http://127.0.0.1:{api_port}"
    os.environ["PAINTOPS_API_KEY"] = get_settings().paintops_api_key
    os.environ["EQUIPMENT_A2A_URL"] = agent_url
    get_settings.cache_clear()
    try:
        with _serve(data_api, api_port), _serve(build_app(agent_url), agent_port):
            yield agent_url
    finally:
        for key, value in saved.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        get_settings.cache_clear()
