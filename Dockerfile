# PaintOps API image, in two stages.
#   builder: installs the Python dependencies into a virtualenv (needs pip, caches).
#   runtime: a clean slim image with only that virtualenv and the app code.

FROM python:3.12-slim AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH

# CPU-only PyTorch first: sentence-transformers (SOP embeddings) would otherwise pull
# the CUDA build, which adds several GB. The model server (vLLM) is a separate image.
RUN pip install torch --index-url https://download.pytorch.org/whl/cpu

# Dependencies only, read from pyproject.toml, so this layer is rebuilt when the
# dependency list changes and not on every code change.
WORKDIR /build
COPY pyproject.toml .
RUN python -c "import tomllib; print('\n'.join(tomllib.load(open('pyproject.toml', 'rb'))['project']['dependencies']))" > requirements.txt \
    && pip install -r requirements.txt


FROM python:3.12-slim AS runtime

ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DEMO_MODE=true \
    SOP_DIR=/app/data/sops \
    CHROMA_DIR=/var/lib/paintops/chroma \
    HF_HOME=/var/lib/paintops/huggingface \
    CHECKPOINT_DB_PATH=/var/lib/paintops/checkpoints/langgraph.db

# Run as a normal user, not root. /var/lib/paintops holds the SOP index and the
# embedding model cache; a named volume mounted there starts with this ownership.
RUN useradd --create-home --uid 10001 paintops \
    && mkdir -p /var/lib/paintops \
    && chown paintops:paintops /var/lib/paintops

COPY --from=builder /opt/venv /opt/venv

WORKDIR /app
COPY --chown=paintops:paintops app ./app
COPY --chown=paintops:paintops scripts ./scripts
COPY --chown=paintops:paintops data/sops ./data/sops

USER paintops
EXPOSE 8000

HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=10 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
