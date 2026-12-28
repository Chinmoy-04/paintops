# The API for a free Render instance (512 MB, a tenth of a CPU): the same app as ../../Dockerfile,
# without PyTorch. The two search models run on ONNX Runtime (app/rag/onnx_models.py), and the
# models and the SOP index are in the image, because a free instance keeps no files.
# Built from the repository root:  docker build -f deploy/render/Dockerfile .

FROM python:3.12-slim AS builder
ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
WORKDIR /build
COPY pyproject.toml deploy/render/constraints.txt ./
# pyproject.toml's dependencies, minus the two that bring PyTorch
RUN python -c "import tomllib; torch = ('sentence-transformers', 'llama-index-embeddings-huggingface'); print('\n'.join(d for d in tomllib.load(open('pyproject.toml', 'rb'))['project']['dependencies'] if not d.startswith(torch)))" > requirements.txt \
    && pip install -c constraints.txt -r requirements.txt onnxruntime tokenizers

FROM scratch AS models
ADD --checksum=sha256:b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21 https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41/onnx/model_quint8_avx2.onnx /embedder/model.onnx
ADD --checksum=sha256:be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037 https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41/tokenizer.json /embedder/tokenizer.json
ADD --checksum=sha256:c80a8b34256ea453093d612e3ac48d3d965a0c0a48c7906709af8b8e28461bf9 https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2/resolve/233902d25c440f23af6f7d6e94d2946bac0bee0a/onnx/model_quint8_avx2.onnx /reranker/model.onnx
ADD --checksum=sha256:d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66 https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2/resolve/233902d25c440f23af6f7d6e94d2946bac0bee0a/tokenizer.json /reranker/tokenizer.json

FROM python:3.12-slim AS runtime
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app \
    PYTHONUNBUFFERED=1 \
    MALLOC_ARENA_MAX=2 \
    DEMO_MODE=true \
    SOP_DIR=/app/data/sops \
    CHROMA_DIR=/var/lib/paintops/chroma \
    CHECKPOINT_DB_PATH=/var/lib/paintops/checkpoints/langgraph.db \
    ONNX_DIR=/opt/models
RUN useradd --create-home --uid 10001 paintops \
    && mkdir -p /var/lib/paintops /app \
    && chown paintops:paintops /var/lib/paintops /app
COPY --from=builder /opt/venv /opt/venv
COPY --from=models --chown=paintops:paintops --chmod=755 / /opt/models
USER paintops
WORKDIR /app
COPY --chown=paintops:paintops app ./app
COPY --chown=paintops:paintops scripts ./scripts
COPY --chown=paintops:paintops data/sops ./data/sops
# Embed the SOPs now, and stop the build if either model does not work.
RUN python -m compileall -q app && python scripts/build_sop_index.py > /tmp/index && cat /tmp/index \
    && grep -q "'vector_index': True" /tmp/index && grep -q "'reranker': True" /tmp/index

# Render says which port to use in PORT.
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
