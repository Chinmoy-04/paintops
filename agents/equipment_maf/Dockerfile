# Equipment specialist on Microsoft Agent Framework, served over A2A (Phase 7A).
# Built from the repository root:  docker build -f agents/equipment_maf/Dockerfile .
# Small on purpose: no PaintOps code, no database driver, no torch. It reaches PaintOps
# only through the API (PAINTOPS_API_BASE + X-PaintOps-Key).

FROM python:3.12-slim

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONPATH=/srv \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DEMO_MODE=true \
    EQUIPMENT_AGENT_PORT=8010

WORKDIR /srv
COPY agents/equipment_maf/requirements.txt /tmp/requirements.txt
RUN pip install -r /tmp/requirements.txt

RUN useradd --create-home --uid 10001 agent
COPY --chown=agent:agent agents/__init__.py agents/__init__.py
COPY --chown=agent:agent agents/equipment_maf/__init__.py agents/equipment_maf/agent.py agents/equipment_maf/server.py agents/equipment_maf/
USER agent
EXPOSE 8010

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=10 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8010/health')"

CMD ["python", "-m", "agents.equipment_maf.server"]
