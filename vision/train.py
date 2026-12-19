"""Fine-tune a small pretrained CNN on the synthetic panel images (Phase 11).

    .venv-vision\\Scripts\\python.exe vision/train.py              # needs data/vision (generate.py)

Steps: load the splits from data/vision/manifest.csv, fine-tune an ImageNet-pretrained
MobileNetV3-Small, keep the epoch with the best validation accuracy, fit a temperature on
the validation split (calibration), measure the test split once, check Grad-CAM, export to
ONNX and check ONNX Runtime gives the same answers. Writes:

    vision/model/defect_classifier.onnx   the served model (probabilities + class maps)
    vision/model/model.json               labels, preprocessing, temperature, metrics
    vision/REPORT.md                      accuracy, confusion matrix, calibration

Why the head is "global average pool -> linear": for such a head the Grad-CAM weights of
a class are exactly that class's linear weights (the gradient of the score with respect to
each feature map is the weight divided by the map size). So the class maps can be part of
the ONNX graph and the CPU service needs no autograd. The script checks this equality.
"""

from __future__ import annotations

import argparse
import csv
import json
import time
from datetime import date
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from torch import nn
from torch.utils.data import DataLoader, Dataset
from torchvision import models

from vision.generate import CLASSES, IMAGE_SIZE

MEAN = [0.485, 0.456, 0.406]  # ImageNet statistics: the pretrained weights expect them
STD = [0.229, 0.224, 0.225]
ROOT = Path(__file__).resolve().parent


class Panels(Dataset):
    def __init__(self, data_dir: Path, split: str, augment: bool):
        with (data_dir / "manifest.csv").open() as f:
            rows = [r for r in csv.DictReader(f) if r["split"] == split]
        self.paths = [data_dir / r["path"] for r in rows]
        self.labels = [CLASSES.index(r["label"]) for r in rows]
        self.severity = [float(r["severity"]) for r in rows]
        self.augment = augment
        self.mean = torch.tensor(MEAN).view(3, 1, 1)
        self.std = torch.tensor(STD).view(3, 1, 1)

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, i):
        arr = np.asarray(Image.open(self.paths[i]).convert("RGB"), dtype=np.float32) / 255.0
        x = torch.from_numpy(arr).permute(2, 0, 1)
        if self.augment and torch.rand(1).item() < 0.5:
            x = x.flip(2)  # left-right only: runs flow downwards, so no up-down flips
        return (x - self.mean) / self.std, self.labels[i]


class DefectNet(nn.Module):
    """MobileNetV3-Small features + global average pool + one linear layer."""

    def __init__(self, pretrained: bool = True):
        super().__init__()
        weights = models.MobileNet_V3_Small_Weights.IMAGENET1K_V1 if pretrained else None
        self.features = models.mobilenet_v3_small(weights=weights).features  # -> (B, 576, h, w)
        self.dropout = nn.Dropout(0.2)
        self.fc = nn.Linear(576, len(CLASSES))

    def forward(self, x):
        return self.fc(self.dropout(self.features(x).mean(dim=(2, 3))))


class Exported(nn.Module):
    """What ONNX gets: calibrated probabilities and one activation map per class."""

    def __init__(self, net: DefectNet, temperature: float):
        super().__init__()
        self.net = net
        self.register_buffer("temperature", torch.tensor(temperature))

    def forward(self, x):
        fmap = self.net.features(x)
        logits = self.net.fc(fmap.mean(dim=(2, 3)))
        probs = torch.softmax(logits / self.temperature, dim=1)
        cams = torch.einsum("kc,bchw->bkhw", self.net.fc.weight, fmap)
        return probs, cams


def predict(model, loader, device):
    model.eval()
    logits, labels = [], []
    with torch.no_grad():
        for x, y in loader:
            logits.append(model(x.to(device)).float().cpu())
            labels.append(torch.as_tensor(y))
    return torch.cat(logits), torch.cat(labels)


def fit_temperature(logits: torch.Tensor, labels: torch.Tensor) -> float:
    """Temperature scaling: one number T that minimises validation NLL of softmax(z / T)."""
    log_t = torch.zeros(1, requires_grad=True)
    opt = torch.optim.LBFGS([log_t], lr=0.1, max_iter=200)

    def closure():
        opt.zero_grad()
        loss = nn.functional.cross_entropy(logits / log_t.exp(), labels)
        loss.backward()
        return loss

    opt.step(closure)
    return float(log_t.detach().exp())


def calibration(probs: torch.Tensor, labels: torch.Tensor, bins: int = 10):
    """Expected calibration error and the reliability table (per confidence bin)."""
    conf, pred = probs.max(dim=1)
    correct = (pred == labels).float()
    edges = torch.linspace(0, 1, bins + 1)
    table, ece = [], 0.0
    for lo, hi in zip(edges[:-1], edges[1:]):
        in_bin = (conf > lo) & (conf <= hi)
        n = int(in_bin.sum())
        if n == 0:
            continue
        acc, avg_conf = float(correct[in_bin].mean()), float(conf[in_bin].mean())
        ece += n / len(labels) * abs(acc - avg_conf)
        table.append((float(lo), float(hi), n, avg_conf, acc))
    return ece, table


def gradcam_check(net: DefectNet, exported: Exported, x: torch.Tensor) -> float:
    """Largest gap between autograd Grad-CAM and the exported class map (both normalised)."""
    net.eval()
    fmap = net.features(x)
    fmap.retain_grad()
    logits = net.fc(fmap.mean(dim=(2, 3)))
    cls = logits.argmax(dim=1)
    logits.gather(1, cls[:, None]).sum().backward()
    weights = fmap.grad.mean(dim=(2, 3), keepdim=True)          # Grad-CAM: pooled gradients
    gradcam = torch.relu((weights * fmap).sum(dim=1))
    with torch.no_grad():
        _, cams = exported(x)
        ours = torch.relu(cams[torch.arange(len(cls)), cls])

    def norm(m):
        return m / m.flatten(1).max(dim=1).values.clamp_min(1e-9)[:, None, None]

    return float((norm(gradcam.detach()) - norm(ours)).abs().max())


def markdown_report(info: dict, confusion: np.ndarray, per_class: list, table_before, table_after,
                    severity_acc: list) -> str:
    lines = [
        "# Vision defect model — report",
        "",
        f"Generated by `vision/train.py` on {info['trained_on']}. Synthetic images from "
        f"`vision/generate.py` ({info['image_size']}×{info['image_size']} px), "
        f"{info['counts']['train']} train / {info['counts']['val']} validation / "
        f"{info['counts']['test']} test images, {len(CLASSES)} classes.",
        "",
        f"- **Model:** {info['architecture']}, ImageNet-pretrained, fine-tuned for "
        f"{info['epochs']} epochs on {info['device']} ({info['train_seconds']:.0f} s); "
        f"best validation accuracy at epoch {info['best_epoch']}.",
        f"- **Test accuracy:** {info['metrics']['test_accuracy']:.3f} "
        f"(validation {info['metrics']['val_accuracy']:.3f}).",
        f"- **Calibration:** temperature T = {info['temperature']:.3f} fitted on validation. "
        f"Test ECE {info['metrics']['test_ece_before']:.3f} before, "
        f"{info['metrics']['test_ece_after']:.3f} after.",
        f"- **Grad-CAM check:** autograd Grad-CAM vs the exported class map, max difference "
        f"{info['metrics']['gradcam_max_diff']:.2e} (normalised maps).",
        f"- **ONNX check:** max probability difference PyTorch vs ONNX Runtime "
        f"{info['metrics']['onnx_max_diff']:.2e}; same prediction on "
        f"{info['metrics']['onnx_agreement']:.3f} of the test split.",
        "",
        "## Per class (test)",
        "",
        "| Class | Precision | Recall | Support |",
        "|---|---|---|---|",
    ]
    lines += [f"| {c} | {p:.3f} | {r:.3f} | {n} |" for c, p, r, n in per_class]
    lines += ["", "## Confusion matrix (test; rows = true, columns = predicted)", "",
              "| true \\ pred | " + " | ".join(CLASSES) + " |",
              "|---" * (len(CLASSES) + 1) + "|"]
    for i, c in enumerate(CLASSES):
        lines.append(f"| **{c}** | " + " | ".join(str(int(v)) for v in confusion[i]) + " |")

    def rel(title, table):
        out = ["", f"## Reliability, {title} (test)", "",
               "| Confidence bin | Images | Mean confidence | Accuracy |", "|---|---|---|---|"]
        out += [f"| {lo:.1f}–{hi:.1f} | {n} | {c:.3f} | {a:.3f} |" for lo, hi, n, c, a in table]
        return out

    lines += rel("before temperature scaling", table_before)
    lines += rel("after temperature scaling (served)", table_after)
    lines += ["", "## Accuracy by defect visibility (test, defect classes only)", "",
              "| Severity | Images | Accuracy |", "|---|---|---|"]
    lines += [f"| {lo:.2f}–{hi:.2f} | {n} | {a:.3f} |" for lo, hi, n, a in severity_acc]
    lines += ["", "Severity is the generator's visibility setting (0 = barely visible, "
              "1 = obvious). Low-confidence answers go to the human labelling queue in the app.", ""]
    return "\n".join(lines)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path, default=Path("data/vision"))
    p.add_argument("--epochs", type=int, default=12)
    p.add_argument("--batch", type=int, default=64)
    p.add_argument("--lr", type=float, default=1e-3)
    p.add_argument("--out", type=Path, default=ROOT / "model")
    args = p.parse_args()

    torch.manual_seed(0)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    train_set = Panels(args.data, "train", augment=True)
    val_set = Panels(args.data, "val", augment=False)
    test_set = Panels(args.data, "test", augment=False)
    loader = lambda ds, shuffle: DataLoader(ds, batch_size=args.batch, shuffle=shuffle, num_workers=2,
                                            persistent_workers=True)
    train_loader, val_loader, test_loader = loader(train_set, True), loader(val_set, False), loader(test_set, False)

    net = DefectNet().to(device)
    opt = torch.optim.AdamW(net.parameters(), lr=args.lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=args.epochs * len(train_loader))
    scaler = torch.amp.GradScaler(enabled=device == "cuda")
    loss_fn = nn.CrossEntropyLoss()
    print(f"device={device} train={len(train_set)} val={len(val_set)} test={len(test_set)} "
          f"params={sum(p.numel() for p in net.parameters()):,}")

    best_acc, best_epoch, best_state = -1.0, 0, None
    started = time.time()
    for epoch in range(1, args.epochs + 1):
        net.train()
        total = 0.0
        for x, y in train_loader:
            x, y = x.to(device), y.to(device)
            opt.zero_grad()
            with torch.autocast(device_type=device, enabled=device == "cuda"):
                loss = loss_fn(net(x), y)
            scaler.scale(loss).backward()
            scaler.step(opt)
            scaler.update()
            sched.step()
            total += loss.item() * len(y)
        logits, labels = predict(net, val_loader, device)
        acc = float((logits.argmax(1) == labels).float().mean())
        print(f"epoch {epoch:2d} loss={total / len(train_set):.4f} val_acc={acc:.4f}")
        if acc > best_acc:
            best_acc, best_epoch = acc, epoch
            best_state = {k: v.detach().clone() for k, v in net.state_dict().items()}
    train_seconds = time.time() - started
    net.load_state_dict(best_state)
    runs = ROOT / "runs"
    runs.mkdir(exist_ok=True)
    torch.save(best_state, runs / "best.pt")  # git-ignored; kept so a failed export needs no retrain

    # Calibration on validation, then the test split is measured once.
    val_logits, val_labels = predict(net, val_loader, device)
    temperature = fit_temperature(val_logits, val_labels)
    test_logits, test_labels = predict(net, test_loader, device)
    probs_before = test_logits.softmax(1)
    probs_after = (test_logits / temperature).softmax(1)
    preds = probs_after.argmax(1)
    test_acc = float((preds == test_labels).float().mean())
    ece_before, table_before = calibration(probs_before, test_labels)
    ece_after, table_after = calibration(probs_after, test_labels)

    k = len(CLASSES)
    confusion = np.zeros((k, k), dtype=int)
    for t, pr in zip(test_labels.tolist(), preds.tolist()):
        confusion[t, pr] += 1
    per_class = []
    for i, c in enumerate(CLASSES):
        tp = confusion[i, i]
        per_class.append((c, tp / max(confusion[:, i].sum(), 1), tp / max(confusion[i].sum(), 1),
                          int(confusion[i].sum())))
    sev = np.array(test_set.severity)
    is_defect = np.array(test_set.labels) > 0
    right = (preds == test_labels).numpy()
    severity_acc = []
    for lo, hi in [(0, 0.25), (0.25, 0.5), (0.5, 0.75), (0.75, 1.0001)]:
        m = is_defect & (sev >= lo) & (sev < hi)
        severity_acc.append((lo, min(hi, 1.0), int(m.sum()), float(right[m].mean()) if m.any() else 0.0))

    # Export: CPU, eval mode, fixed 160x160 input, dynamic batch.
    net = net.cpu().eval()
    exported = Exported(net, temperature).eval()
    sample = torch.stack([test_set[i][0] for i in range(16)])
    gradcam_diff = gradcam_check(net, exported, sample.clone())
    args.out.mkdir(parents=True, exist_ok=True)
    onnx_path = args.out / "defect_classifier.onnx"
    torch.onnx.export(
        exported, (sample[:2],), str(onnx_path), input_names=["image"], output_names=["probs", "cams"],
        dynamic_shapes={"x": {0: torch.export.Dim("batch", max=64)}}, dynamo=True, external_data=False,
        verbose=False,
    )

    import onnxruntime as ort

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    onnx_probs = []
    for x, _ in test_loader:
        onnx_probs.append(session.run(["probs"], {"image": x.numpy()})[0])
    onnx_probs = np.concatenate(onnx_probs)
    onnx_diff = float(np.abs(onnx_probs - probs_after.numpy()).max())
    onnx_agree = float((onnx_probs.argmax(1) == preds.numpy()).mean())

    info = {
        "version": f"defect-mnv3s-{date.today().isoformat()}",
        "architecture": "MobileNetV3-Small + global average pool + linear",
        "classes": list(CLASSES),
        "image_size": IMAGE_SIZE,
        "mean": MEAN,
        "std": STD,
        "temperature": temperature,
        "epochs": args.epochs,
        "best_epoch": best_epoch,
        "device": torch.cuda.get_device_name(0) if device == "cuda" else "cpu",
        "train_seconds": train_seconds,
        "trained_on": date.today().isoformat(),
        "counts": {"train": len(train_set), "val": len(val_set), "test": len(test_set)},
        "metrics": {
            "val_accuracy": best_acc,
            "test_accuracy": test_acc,
            "test_ece_before": ece_before,
            "test_ece_after": ece_after,
            "gradcam_max_diff": gradcam_diff,
            "onnx_max_diff": onnx_diff,
            "onnx_agreement": onnx_agree,
            "confusion": confusion.tolist(),
        },
    }
    (args.out / "model.json").write_text(json.dumps(info, indent=2))
    (ROOT / "REPORT.md").write_text(
        markdown_report(info, confusion, per_class, table_before, table_after, severity_acc), encoding="utf-8")
    print(json.dumps({k: v for k, v in info["metrics"].items() if k != "confusion"}, indent=2))
    print(f"T={temperature:.3f}  onnx={onnx_path} ({onnx_path.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
