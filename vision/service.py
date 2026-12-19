"""The vision service (Phase 11): FastAPI + ONNX Runtime on the CPU.

    uvicorn vision.service:app --port 8002

POST /classify   {"image": "<base64 PNG/JPEG>"} -> defect type, confidence, all class
                 probabilities and a Grad-CAM heatmap (base64 RGBA PNG, same size as the input)
GET  /sample     a synthetic panel image from vision/generate.py (for the n8n simulator)
GET  /health     model version and classes
"""

from __future__ import annotations

import base64
import binascii
import io
import json
import os
import random
from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, HTTPException, Query
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field

from vision.generate import CLASSES, render_png

MODEL_DIR = Path(os.environ.get("VISION_MODEL_DIR", Path(__file__).resolve().parent / "model"))
MAX_IMAGE_BYTES = 5_000_000
MAX_SIDE = 4096

# A small "inferno"-like colour ramp for the heatmap (value 0 -> 1).
_RAMP = np.array([[0, 0, 4], [87, 16, 110], [188, 55, 84], [249, 142, 9], [252, 255, 164]], dtype=float)


class ClassifyRequest(BaseModel):
    image: str = Field(..., description="Base64-encoded PNG or JPEG", max_length=MAX_IMAGE_BYTES * 4 // 3 + 4)


class ClassifyResponse(BaseModel):
    defect_type: str
    confidence: float
    probabilities: dict[str, float]
    heatmap: str = Field(..., description="Base64 RGBA PNG, same size as the input image")
    model_version: str


class Classifier:
    def __init__(self, model_dir: Path = MODEL_DIR):
        self.meta = json.loads((model_dir / "model.json").read_text())
        self.session = ort.InferenceSession(str(model_dir / "defect_classifier.onnx"),
                                            providers=["CPUExecutionProvider"])
        self.size = int(self.meta["image_size"])
        self.mean = np.array(self.meta["mean"], dtype=np.float32).reshape(3, 1, 1)
        self.std = np.array(self.meta["std"], dtype=np.float32).reshape(3, 1, 1)
        if tuple(self.meta["classes"]) != CLASSES:
            raise RuntimeError("model.json classes do not match vision/generate.py CLASSES")

    def classify(self, image: Image.Image) -> dict:
        rgb = image.convert("RGB")
        small = rgb.resize((self.size, self.size), Image.Resampling.BILINEAR)
        x = np.asarray(small, dtype=np.float32).transpose(2, 0, 1) / 255.0
        x = ((x - self.mean) / self.std)[None].astype(np.float32)
        probs, cams = self.session.run(["probs", "cams"], {"image": x})
        probs, cams = probs[0], cams[0]
        top = int(probs.argmax())
        return {
            "defect_type": CLASSES[top],
            "confidence": float(probs[top]),
            "probabilities": {c: round(float(p), 4) for c, p in zip(CLASSES, probs)},
            "heatmap": _heatmap_png(cams[top], rgb.size),
            "model_version": self.meta["version"],
        }


def _heatmap_png(cam: np.ndarray, size: tuple[int, int]) -> str:
    """ReLU, scale to 0..1, upsample to the image size, colour it, alpha = strength."""
    cam = np.maximum(cam, 0)
    cam = cam / cam.max() if cam.max() > 0 else cam
    up = np.asarray(Image.fromarray(cam.astype(np.float32)).resize(size, Image.Resampling.BILINEAR))
    up = np.clip(up, 0, 1)
    pos = up * (len(_RAMP) - 1)
    lo = np.floor(pos).astype(int).clip(0, len(_RAMP) - 2)
    frac = (pos - lo)[..., None]
    rgb = _RAMP[lo] * (1 - frac) + _RAMP[lo + 1] * frac
    alpha = (up * 200)[..., None]
    rgba = np.concatenate([rgb, alpha], axis=2).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(rgba).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def decode_image(b64: str) -> Image.Image:
    """Base64 -> a loaded PIL image; ValueError with a reason when it is not one."""
    if "," in b64[:100] and b64.startswith("data:"):
        b64 = b64.split(",", 1)[1]  # accept data URLs from browsers
    try:
        raw = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("image is not valid base64") from None
    if len(raw) > MAX_IMAGE_BYTES:
        raise ValueError(f"image is larger than {MAX_IMAGE_BYTES} bytes")
    try:
        image = Image.open(io.BytesIO(raw))
        if max(image.size) > MAX_SIDE:
            raise ValueError(f"image is larger than {MAX_SIDE} px on a side")
        image.load()
    except (UnidentifiedImageError, OSError):
        raise ValueError("image is not a readable PNG or JPEG") from None
    return image


@lru_cache
def get_classifier() -> Classifier:
    return Classifier()


app = FastAPI(title="PaintOps vision", version="1.0")


@app.get("/health")
def health() -> dict:
    meta = get_classifier().meta
    return {"status": "ok", "model_version": meta["version"], "classes": meta["classes"]}


@app.post("/classify", response_model=ClassifyResponse)
def classify(req: ClassifyRequest) -> dict:
    try:
        image = decode_image(req.image)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    return get_classifier().classify(image)


@app.get("/sample")
def sample(
    defect: str | None = Query(None, description="One of the classes; random when omitted"),
    seed: int | None = Query(None, ge=0, le=2**31),
) -> dict:
    if defect is not None and defect not in CLASSES:
        raise HTTPException(status_code=422, detail=f"defect must be one of {list(CLASSES)}")
    label = defect or random.choice(CLASSES)
    # Seeds below 1,000,000 never collide with the training/validation/test images.
    seed = seed if seed is not None else random.randrange(0, 1_000_000)
    return {"label": label, "seed": seed, "image": base64.b64encode(render_png(label, seed)).decode()}
