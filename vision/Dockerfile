# PaintOps vision service (Phase 11): the defect classifier served on the CPU with ONNX
# Runtime. Built from the repository root (context "."). The model files are committed
# (vision/model/); training happens outside the container, on the host GPU.

FROM python:3.12-slim

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONPATH=/app \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

COPY vision/requirements.txt /tmp/requirements.txt
RUN pip install -r /tmp/requirements.txt && useradd --create-home --uid 10001 vision

WORKDIR /app
COPY --chown=vision:vision vision/__init__.py vision/generate.py vision/service.py ./vision/
COPY --chown=vision:vision vision/model ./vision/model

USER vision
EXPOSE 8002

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=10 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8002/health')"

CMD ["uvicorn", "vision.service:app", "--host", "0.0.0.0", "--port", "8002", "--workers", "1"]
