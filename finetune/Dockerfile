# QLoRA training container (Phase 12). GPU only; run through Compose:
#   docker compose --profile finetune run --rm finetune python -m finetune.train
# The CUDA runtime comes inside the torch wheel; the host driver is passed in by Docker.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /work

# Triton (used by torch and bitsandbytes kernels) compiles a small helper with a C compiler.
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/*

RUN pip install torch==2.14.1 --index-url https://download.pytorch.org/whl/cu130
COPY finetune/requirements.txt /tmp/requirements.txt
RUN pip install -r /tmp/requirements.txt

COPY finetune/ /work/finetune/
