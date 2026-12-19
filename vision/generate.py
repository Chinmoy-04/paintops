"""Procedural generator of synthetic painted-panel images (Phase 11).

Each image is a close-up of a painted body panel: a base colour, a lighting gradient, a
soft highlight band and sensor noise. Six defect types are drawn on top, plus a clean
"no_defect" class. Every image comes from one integer seed, so the dataset is
reproducible and does not need to be committed.

    python vision/generate.py --out data/vision            # train/val/test splits
    python vision/generate.py --out data/vision --train 50 --val 10 --test 10  # quick

Only numpy and Pillow are needed, so the vision service reuses `render()` to make sample
images for the n8n line simulator.
"""

from __future__ import annotations

import argparse
import csv
import io
from pathlib import Path

import numpy as np
from PIL import Image

# Same six names and order as app/schemas/event.py DEFECT_TYPES (a test checks this);
# copied so the vision service does not depend on the PaintOps app package.
DEFECT_TYPES = (
    "orange_peel",
    "runs_sags",
    "dust_inclusion",
    "uneven_coverage",
    "fisheye_craters",
    "color_mismatch",
)
CLASSES = ("no_defect", *DEFECT_TYPES)
IMAGE_SIZE = 160

# Typical car colours (RGB), jittered per image.
PALETTE = (
    (200, 30, 35), (20, 40, 110), (235, 235, 238), (25, 25, 28), (130, 135, 140),
    (190, 190, 195), (15, 90, 60), (210, 120, 20), (90, 20, 40), (60, 110, 170),
)
PRIMER = np.array([150.0, 150.0, 148.0])


def _blur(a: np.ndarray, r: int) -> np.ndarray:
    """Approximate Gaussian blur: three box blurs (cumulative sums) along both axes."""
    if r < 1:
        return a
    out = a.astype(np.float64)
    for axis in (0, 1):
        for _ in range(3):
            pad = [(0, 0)] * out.ndim
            pad[axis] = (r + 1, r)
            c = np.cumsum(np.pad(out, pad, mode="edge"), axis=axis)
            hi = np.take(c, range(2 * r + 1, c.shape[axis]), axis=axis)
            lo = np.take(c, range(0, c.shape[axis] - 2 * r - 1), axis=axis)
            out = (hi - lo) / (2 * r + 1)
    return out


def _smooth_noise(rng: np.random.Generator, size: int, r: int) -> np.ndarray:
    """Blurred noise scaled to zero mean and unit spread."""
    n = _blur(rng.normal(size=(size, size)), r)
    return (n - n.mean()) / (n.std() + 1e-9)


def _panel(rng: np.random.Generator, size: int) -> tuple[np.ndarray, np.ndarray]:
    """A clean panel: returns (rgb float image, base colour)."""
    base = np.array(PALETTE[rng.integers(len(PALETTE))], dtype=float)
    base = np.clip(base + rng.normal(0, 10, 3), 5, 250)
    yy, xx = np.mgrid[0:size, 0:size] / size
    # Lighting gradient in a random direction.
    angle = rng.uniform(0, 2 * np.pi)
    grad = (np.cos(angle) * (xx - 0.5) + np.sin(angle) * (yy - 0.5)) * rng.uniform(0.1, 0.35)
    # Soft highlight band (reflection of the booth lights).
    b_angle = rng.uniform(0, np.pi)
    dist = np.cos(b_angle) * (xx - rng.uniform(0.2, 0.8)) + np.sin(b_angle) * (yy - rng.uniform(0.2, 0.8))
    band = np.exp(-(dist / rng.uniform(0.04, 0.12)) ** 2) * rng.uniform(0.15, 0.45)
    shade = 1.0 + grad
    img = base[None, None, :] * shade[..., None] + 255 * band[..., None] * 0.6
    # Metallic flake on some panels: faint sparse sparkles (not defects).
    if rng.random() < 0.3:
        flakes = (rng.random((size, size)) < 0.01) * rng.uniform(6, 14)
        img += flakes[..., None]
    return img, base


def _orange_peel(img, rng, size, s):
    # Fine bumpy texture: shows across the panel and most strongly in the highlight.
    tex = _smooth_noise(rng, size, int(rng.integers(1, 3)))
    light = img.mean(axis=2) / 255.0
    img += (tex * (3 + 7 * s) * (0.5 + light))[..., None]


def _runs_sags(img, rng, size, s):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    mask = np.zeros((size, size))
    top = rng.uniform(0.05, 0.5) * size
    for _ in range(int(rng.integers(1, 5))):
        x0 = rng.uniform(0.1, 0.9) * size
        w = rng.uniform(3, 7) * (0.7 + 0.6 * s)
        length = rng.uniform(25, 80) * (0.6 + 0.5 * s)
        y1 = top + length
        body = (np.abs(xx - x0) < w) & (yy > top) & (yy < y1)
        tip = ((xx - x0) / (w * 1.4)) ** 2 + ((yy - y1) / (w * 1.6)) ** 2 < 1
        mask = np.maximum(mask, body | tip)
    mask = _blur(mask, 1)
    # Thicker paint: darker, with a bright edge on the lit side.
    edge = np.clip(mask - np.roll(mask, 2, axis=1), 0, 1)
    img *= (1 - (0.12 + 0.18 * s) * mask)[..., None]
    img += (edge * (40 + 60 * s))[..., None]


def _dust(img, rng, size, s):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    specks = np.zeros((size, size))
    halo = np.zeros((size, size))
    for _ in range(int(rng.integers(1, 9))):
        cx, cy = rng.uniform(5, size - 5, 2)
        r = rng.uniform(1.0, 2.6)
        d2 = (xx - cx) ** 2 + (yy - cy) ** 2
        specks = np.maximum(specks, d2 < r * r)
        halo = np.maximum(halo, np.exp(-d2 / (2 * (r * 2.5) ** 2)))
    dark = rng.random() < 0.7
    sign = -1 if dark else 1
    img += (sign * specks * (60 + 80 * s) + halo * (10 + 15 * s))[..., None]


def _uneven(img, rng, size, s):
    if rng.random() < 0.5:
        blot = _smooth_noise(rng, size, int(size / 10))
        mix = np.clip((blot - 0.3) * 1.2, 0, 1) * (0.3 + 0.4 * s)
    else:  # spray-pass stripes
        yy = np.mgrid[0:size, 0:size][0] / size
        period = rng.uniform(0.15, 0.35)
        mix = (0.5 + 0.5 * np.sin(2 * np.pi * yy / period + rng.uniform(0, 6))) * (0.2 + 0.3 * s)
    img[:] = img * (1 - mix[..., None]) + PRIMER[None, None, :] * mix[..., None]


def _fisheye(img, rng, size, s):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    for _ in range(int(rng.integers(1, 7))):
        cx, cy = rng.uniform(10, size - 10, 2)
        r = rng.uniform(3, 9) * (0.7 + 0.5 * s)
        d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
        crater = np.clip(1 - d / r, 0, 1) ** 0.7
        rim = np.exp(-((d - r) / 1.3) ** 2)
        img[:] = img * (1 - 0.6 * crater[..., None]) + PRIMER * 0.6 * crater[..., None]
        img += (rim * (35 + 45 * s))[..., None]


def _seam(rng, size) -> np.ndarray:
    """Boolean mask of one side of a panel gap, and the gap line itself darkened later."""
    yy, xx = np.mgrid[0:size, 0:size] / size
    angle = rng.uniform(-0.4, 0.4) + (np.pi / 2 if rng.random() < 0.5 else 0)
    return (np.cos(angle) * (xx - rng.uniform(0.3, 0.7)) + np.sin(angle) * (yy - rng.uniform(0.3, 0.7)))


def _draw_gap(img, dist):
    gap = np.exp(-(dist * IMAGE_SIZE / 1.2) ** 2)
    img *= (1 - 0.7 * gap)[..., None]


def _color_mismatch(img, rng, size, s, dist):
    side = dist > 0
    shift = rng.normal(0, 1, 3)
    shift = shift / (np.linalg.norm(shift) + 1e-9) * (18 + 30 * s)
    img[side] += shift


DRAW = {
    "orange_peel": _orange_peel,
    "runs_sags": _runs_sags,
    "dust_inclusion": _dust,
    "uneven_coverage": _uneven,
    "fisheye_craters": _fisheye,
}


def render(label: str, seed: int, size: int = IMAGE_SIZE) -> tuple[Image.Image, float]:
    """Draw one panel with the given defect (or "no_defect"). Returns (image, severity).

    Severity in [0, 1] sets how visible the defect is (0 for no_defect).
    """
    if label not in CLASSES:
        raise ValueError(f"Unknown label {label!r}; expected one of {CLASSES}")
    rng = np.random.default_rng(seed)
    img, _ = _panel(rng, size)
    severity = 0.0 if label == "no_defect" else float(rng.uniform(0, 1))
    # A panel gap appears on a third of the clean panels and on every colour mismatch,
    # so the model has to look at the colour on each side, not at the line.
    dist = _seam(rng, size)
    if label == "color_mismatch":
        _color_mismatch(img, rng, size, severity, dist)
        _draw_gap(img, dist)
    elif label == "no_defect" and rng.random() < 0.33:
        _draw_gap(img, dist)
    elif label in DRAW:
        DRAW[label](img, rng, size, severity)
    img += rng.normal(0, rng.uniform(1.5, 4.0), img.shape)  # sensor noise
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)), severity


def render_png(label: str, seed: int, size: int = IMAGE_SIZE) -> bytes:
    """`render()` encoded as PNG bytes."""
    image, _ = render(label, seed, size)
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


SPLIT_SEED_BASE = {"train": 1_000_000, "val": 2_000_000, "test": 3_000_000}


def image_seed(split: str, label: str, index: int) -> int:
    """Seeds never overlap between splits or classes, so no image is in two splits."""
    return SPLIT_SEED_BASE[split] + CLASSES.index(label) * 100_000 + index


def write_dataset(out: Path, counts: dict[str, int], size: int = IMAGE_SIZE) -> Path:
    """Write `out/<split>/<class>/<seed>.png` and `out/manifest.csv`. Returns the manifest."""
    out.mkdir(parents=True, exist_ok=True)
    manifest = out / "manifest.csv"
    with manifest.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["path", "split", "label", "seed", "severity"])
        for split, n in counts.items():
            for label in CLASSES:
                folder = out / split / label
                folder.mkdir(parents=True, exist_ok=True)
                for i in range(n):
                    seed = image_seed(split, label, i)
                    image, severity = render(label, seed, size)
                    path = folder / f"{seed}.png"
                    image.save(path)
                    writer.writerow([path.relative_to(out).as_posix(), split, label, seed, f"{severity:.3f}"])
    return manifest


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--out", type=Path, default=Path("data/vision"))
    p.add_argument("--train", type=int, default=600, help="images per class")
    p.add_argument("--val", type=int, default=150, help="images per class")
    p.add_argument("--test", type=int, default=150, help="images per class")
    p.add_argument("--size", type=int, default=IMAGE_SIZE)
    args = p.parse_args()
    counts = {"train": args.train, "val": args.val, "test": args.test}
    manifest = write_dataset(args.out, counts, args.size)
    total = sum(counts.values()) * len(CLASSES)
    print(f"wrote {total} images ({len(CLASSES)} classes) and {manifest}")


if __name__ == "__main__":
    main()
