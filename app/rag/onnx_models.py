"""The two search models on ONNX Runtime instead of PyTorch, for a server with 512 MB.

PyTorch and sentence-transformers alone need more memory than a free Render instance has.
The authors of both models also publish them as quantized ONNX files (23 MB each): the same
models with weights rounded to 8 bits. ONNX_DIR switches to them:

    <ONNX_DIR>/embedder/{model.onnx,tokenizer.json}   all-MiniLM-L6-v2
    <ONNX_DIR>/reranker/{model.onnx,tokenizer.json}   ms-marco-MiniLM-L6-v2

deploy/render/Dockerfile downloads them.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
from llama_index.core.base.embeddings.base import BaseEmbedding
from llama_index.core.bridge.pydantic import PrivateAttr


class _Model:
    def __init__(self, folder: Path, max_tokens: int) -> None:
        import onnxruntime as ort
        from tokenizers import Tokenizer

        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_tokens)
        self.tokenizer.enable_padding()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.enable_cpu_mem_arena = False  # slower by a little, and gives memory back
        self.session = ort.InferenceSession(str(folder / "model.onnx"), options, providers=["CPUExecutionProvider"])

    def run(self, inputs: list[Any]) -> tuple[np.ndarray, np.ndarray]:
        """(the model's output, the attention mask) for texts or (text, text) pairs."""
        encoded = self.tokenizer.encode_batch(inputs)
        mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
        feed = {
            "input_ids": np.array([e.ids for e in encoded], dtype=np.int64),
            "attention_mask": mask,
            "token_type_ids": np.array([e.type_ids for e in encoded], dtype=np.int64),
        }
        return self.session.run(None, feed)[0], mask


def mean_pool(tokens: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """One vector of length 1 per text: the mean of its real (not padding) token vectors."""
    weights = mask[..., None].astype(np.float32)
    vectors = (tokens * weights).sum(axis=1) / weights.sum(axis=1)
    return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)


class OnnxEmbedding(BaseEmbedding):
    """A LlamaIndex embedding model, so the index and the memory store use it unchanged."""

    _model: _Model = PrivateAttr()

    def __init__(self, folder: Path) -> None:
        super().__init__(model_name="all-MiniLM-L6-v2 (ONNX)")
        self._model = _Model(folder, max_tokens=256)

    def _get_text_embeddings(self, texts: list[str]) -> list[list[float]]:
        return mean_pool(*self._model.run(texts)).tolist()

    def _get_text_embedding(self, text: str) -> list[float]:
        return self._get_text_embeddings([text])[0]

    def _get_query_embedding(self, query: str) -> list[float]:
        return self._get_text_embedding(query)

    async def _aget_query_embedding(self, query: str) -> list[float]:
        return self._get_text_embedding(query)


class OnnxCrossEncoder:
    """The one method of sentence-transformers' CrossEncoder that app/rag/rerank.py calls."""

    def __init__(self, folder: Path) -> None:
        self._model = _Model(folder, max_tokens=512)

    def predict(self, pairs: list[tuple[str, str]], **_: Any) -> np.ndarray:
        return self._model.run(pairs)[0][:, 0]
