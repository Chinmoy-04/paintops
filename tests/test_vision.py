"""Phase 11: the image generator, the vision service, and images in investigations."""

from __future__ import annotations

import base64
import io

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.schemas.event import DEFECT_TYPES
from vision.generate import CLASSES, SPLIT_SEED_BASE, image_seed, render, render_png
from vision.service import app as vision_app

from tests.test_api import KEY, client, follow, post_and_wait  # noqa: F401  (fixture)


def _b64(label: str, seed: int) -> str:
    return base64.b64encode(render_png(label, seed)).decode()


# ---------------------------------------------------------------------------
# Generator
# ---------------------------------------------------------------------------


def test_generator_classes_match_the_app() -> None:
    assert CLASSES == ("no_defect", *DEFECT_TYPES)


def test_render_is_deterministic_and_sized() -> None:
    a, sev_a = render("fisheye_craters", 42)
    b, sev_b = render("fisheye_craters", 42)
    assert a.size == (160, 160) and a.mode == "RGB"
    assert a.tobytes() == b.tobytes() and sev_a == sev_b
    assert render("no_defect", 42)[1] == 0.0
    assert render("dust_inclusion", 43)[0].tobytes() != a.tobytes()
    with pytest.raises(ValueError):
        render("scratch", 1)


def test_split_seeds_never_overlap() -> None:
    seeds = {
        image_seed(split, label, i)
        for split in SPLIT_SEED_BASE
        for label in CLASSES
        for i in range(0, 100_000, 997)
    }
    assert len(seeds) == len(SPLIT_SEED_BASE) * len(CLASSES) * len(range(0, 100_000, 997))
    # The service's random samples use seeds below every split.
    assert min(SPLIT_SEED_BASE.values()) >= 1_000_000


# ---------------------------------------------------------------------------
# Vision service (the committed ONNX model)
# ---------------------------------------------------------------------------


@pytest.fixture(scope="module")
def vision() -> TestClient:
    with TestClient(vision_app) as c:
        yield c


def test_health_reports_the_model(vision: TestClient) -> None:
    body = vision.get("/health").json()
    assert body["status"] == "ok" and body["classes"] == list(CLASSES)
    assert body["model_version"].startswith("defect-")


def test_classify_test_split_images(vision: TestClient) -> None:
    """Held-out test images (never trained on): at least 90% right, a full response."""
    right = 0
    for label in CLASSES:
        for i in range(5):
            r = vision.post("/classify", json={"image": _b64(label, image_seed("test", label, i))})
            assert r.status_code == 200, r.text
            body = r.json()
            right += body["defect_type"] == label
            assert set(body["probabilities"]) == set(CLASSES)
            assert abs(sum(body["probabilities"].values()) - 1) < 1e-3
            assert body["confidence"] == pytest.approx(max(body["probabilities"].values()), abs=1e-3)
    assert right / (len(CLASSES) * 5) >= 0.9


def test_heatmap_matches_the_input_size(vision: TestClient) -> None:
    image = render("runs_sags", image_seed("test", "runs_sags", 0))[0].resize((320, 240))
    buf = io.BytesIO()
    image.save(buf, format="JPEG")
    body = vision.post("/classify", json={"image": base64.b64encode(buf.getvalue()).decode()}).json()
    heat = Image.open(io.BytesIO(base64.b64decode(body["heatmap"])))
    assert heat.mode == "RGBA" and heat.size == (320, 240)
    alpha = heat.getchannel("A")
    assert alpha.getextrema()[1] > 100  # the map highlights somewhere


def test_classify_rejects_what_is_not_an_image(vision: TestClient) -> None:
    assert vision.post("/classify", json={"image": "not base64!"}).status_code == 422
    junk = base64.b64encode(b"hello, not a picture").decode()
    r = vision.post("/classify", json={"image": junk})
    assert r.status_code == 422 and "PNG or JPEG" in r.json()["detail"]


def test_sample_returns_a_generated_image(vision: TestClient) -> None:
    body = vision.get("/sample", params={"defect": "color_mismatch", "seed": 7}).json()
    assert body["label"] == "color_mismatch" and body["seed"] == 7
    assert base64.b64decode(body["image"]) == render_png("color_mismatch", 7)
    assert vision.get("/sample", params={"defect": "scratch"}).status_code == 422
    assert vision.get("/sample").json()["label"] in CLASSES


# ---------------------------------------------------------------------------
# Images in investigations (the vision service runs in-process)
# ---------------------------------------------------------------------------


@pytest.fixture
def vision_in_process(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.services.vision.vision_client", lambda: TestClient(vision_app, base_url="http://vision"))


def _image_event(n: str, label: str, seed: int, **extra) -> dict:
    return {
        "event_id": f"QC-IMG-{n}",
        "timestamp": "2026-10-30T12:00:00Z",
        "plant_id": "PLANT-01",
        "production_line": "PAINT-LINE-01",
        "booth_id": "BOOTH-03",
        "body_id": f"CAR-IMG-{n}",
        "image": _b64(label, seed),
        "telemetry": {"humidity_pct": 72.0},
        **extra,
    }


# Test-split seeds the committed model classifies confidently (checked in the tests).
ORANGE = image_seed("test", "orange_peel", 0)
CLEAN = image_seed("test", "no_defect", 0)


def test_confident_image_is_classified_and_investigated(client: TestClient, vision_in_process: None) -> None:  # noqa: F811
    inv = post_and_wait(client, _image_event("1", "orange_peel", ORANGE))["investigation_id"]
    detail = client.get(f"/api/investigations/{inv}").json()
    assert detail["event"]["defect_type"] == "orange_peel"
    assert detail["event"]["model_confidence"] >= 0.9
    image = detail["image"]
    assert image["status"] == "classified" and image["predicted_type"] == "orange_peel"
    assert image["label"] == "orange_peel"
    assert detail["status"] in {"awaiting_approval", "monitored"}

    png = client.get(image["image_url"])
    assert png.status_code == 200 and png.headers["content-type"] == "image/png"
    heat = client.get(image["heatmap_url"])
    assert heat.status_code == 200 and Image.open(io.BytesIO(heat.content)).size == (160, 160)

    steps = client.get(f"/api/investigations/{inv}/steps").json()
    nodes = [s["node"] for s in steps if s["kind"] == "node" and not s["namespace"]]
    assert nodes[:3] == ["intake", "classify_defect", "triage"]
    # The run state keeps only the image id, never the base64.
    assert all("image" not in (s.get("payload") or {}).get("event", {}) for s in steps)

    gallery = client.get("/api/images").json()
    assert gallery[0]["image_id"] == image["image_id"] and gallery[0]["booth_id"] == "BOOTH-03"


def test_photo_scenario_is_named_by_the_model(client: TestClient, vision_in_process: None) -> None:  # noqa: F811
    r = client.post("/api/scenarios/booth06_photo", headers=KEY)
    assert r.status_code == 202, r.text
    inv = r.json()["investigation_id"]
    follow(client, inv)
    detail = client.get(f"/api/investigations/{inv}").json()
    assert detail["event"]["booth_id"] == "BOOTH-06" and detail["event"]["defect_type"] == "color_mismatch"
    assert detail["image"]["status"] == "classified" and detail["image"]["heatmap_url"]
    assert detail["severity"] == "high" and detail["status"] == "awaiting_approval"  # a very sure answer goes to a person


def test_clean_panel_ends_with_no_defect(client: TestClient, vision_in_process: None) -> None:  # noqa: F811
    inv = post_and_wait(client, _image_event("2", "no_defect", CLEAN))["investigation_id"]
    detail = client.get(f"/api/investigations/{inv}").json()
    assert detail["status"] == "no_defect"
    assert detail["event"]["defect_type"] == "no_defect"
    assert detail["ticket"] is None and detail["severity"] is None


def test_low_confidence_goes_to_the_labelling_queue(
    client: TestClient, vision_in_process: None, monkeypatch: pytest.MonkeyPatch  # noqa: F811
) -> None:
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "vision_confidence_threshold", 1.01)  # nothing is sure enough
    inv = post_and_wait(client, _image_event("3", "orange_peel", ORANGE))["investigation_id"]
    detail = client.get(f"/api/investigations/{inv}").json()
    assert detail["status"] == "awaiting_label"
    assert detail["event"]["defect_type"] == "unclassified"
    assert detail["image"]["status"] == "needs_label"
    assert detail["image"]["predicted_type"] == "orange_peel"  # the model's guess is shown

    queue = client.get("/api/images", params={"status": "needs_label"}).json()
    assert [q["investigation_id"] for q in queue] == [inv]
    steps = client.get(f"/api/investigations/{inv}/steps").json()
    paused = [s for s in steps if s["kind"] == "interrupt"]
    assert paused[-1]["node"] == "label_image"
    assert paused[-1]["payload"]["interrupts"][0]["value"]["type"] == "label_required"

    # A review decision is refused while it waits for a label; a bad label too.
    assert client.post(f"/api/investigations/{inv}/decision", json={"decision": "approved", "reviewer": "x"}).status_code == 409
    assert client.post(f"/api/investigations/{inv}/label", json={"label": "scratch", "labeller": "ana"}).status_code == 422

    r = client.post(f"/api/investigations/{inv}/label", json={"label": "dust_inclusion", "labeller": "ana"})
    assert r.status_code == 200, r.text
    detail = client.get(f"/api/investigations/{inv}").json()
    assert detail["event"]["defect_type"] == "dust_inclusion"  # the person's label wins
    assert detail["event"]["model_confidence"] == 1.0
    assert detail["image"]["status"] == "labelled" and detail["image"]["labelled_by"] == "ana"
    assert detail["status"] in {"awaiting_approval", "monitored"}
    # Labelled once: a second label is refused.
    assert client.post(f"/api/investigations/{inv}/label", json={"label": "no_defect", "labeller": "ana"}).status_code == 409


def test_label_no_defect_ends_the_run(
    client: TestClient, vision_in_process: None, monkeypatch: pytest.MonkeyPatch  # noqa: F811
) -> None:
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "vision_confidence_threshold", 1.01)
    inv = post_and_wait(client, _image_event("4", "no_defect", CLEAN))["investigation_id"]
    r = client.post(f"/api/investigations/{inv}/label", json={"label": "no_defect", "labeller": "ana"})
    assert r.status_code == 200 and r.json()["status"] == "no_defect"


def test_vision_service_down_sends_the_image_to_a_person(
    client: TestClient, monkeypatch: pytest.MonkeyPatch  # noqa: F811
) -> None:
    def down() -> httpx.Client:
        return httpx.Client(base_url="http://127.0.0.1:9", timeout=0.5)

    monkeypatch.setattr("app.services.vision.vision_client", down)
    inv = post_and_wait(client, _image_event("5", "orange_peel", ORANGE))["investigation_id"]
    detail = client.get(f"/api/investigations/{inv}").json()
    assert detail["status"] == "awaiting_label"
    assert detail["image"]["predicted_type"] is None
    assert detail["image"]["error"].startswith("Vision service failed")


def test_label_sent_with_the_image_wins(client: TestClient, vision_in_process: None) -> None:  # noqa: F811
    payload = _image_event("6", "orange_peel", ORANGE, defect_type="runs_sags", model_confidence=0.8)
    inv = post_and_wait(client, payload)["investigation_id"]
    detail = client.get(f"/api/investigations/{inv}").json()
    assert detail["event"]["defect_type"] == "runs_sags"
    assert detail["image"]["predicted_type"] == "orange_peel" and detail["image"]["label"] is None


def test_event_needs_a_label_or_a_valid_image(client: TestClient) -> None:  # noqa: F811
    bare = _image_event("7", "orange_peel", ORANGE)
    bare.pop("image")
    assert client.post("/api/events", json=bare, headers=KEY).status_code == 422
    bad = _image_event("8", "orange_peel", ORANGE, image=base64.b64encode(b"GIF89a....").decode())
    r = client.post("/api/events", json=bad, headers=KEY)
    assert r.status_code == 422 and "PNG or JPEG" in r.json()["detail"]
    assert client.get("/api/investigations").json() == []  # nothing was stored


def test_fork_keeps_the_image(client: TestClient, vision_in_process: None) -> None:  # noqa: F811
    inv = post_and_wait(client, _image_event("9", "orange_peel", ORANGE))["investigation_id"]
    history = client.get(f"/api/investigations/{inv}/history", params={"summary": True}).json()
    cp = next(h for h in history if h["next"] == ["classify_defect"])
    refused = client.post(f"/api/investigations/{inv}/fork", json={"checkpoint_id": cp["checkpoint_id"], "edits": {"event": {"image_id": "other"}}})
    assert refused.status_code == 409 and "image" in refused.json()["detail"]

    r = client.post(f"/api/investigations/{inv}/fork", json={"checkpoint_id": cp["checkpoint_id"], "edits": {"recurrence_count": 1}})
    assert r.status_code == 202, r.text
    fork = r.json()["investigation_id"]
    follow(client, fork)
    image_id = client.get(f"/api/investigations/{inv}").json()["image"]["image_id"]
    latest = client.get(f"/api/investigations/{fork}/history").json()[0]["values"]
    assert latest["event"]["image_id"] == image_id  # the image survived the copy
    assert latest["vision"]["label"] == "orange_peel"  # classified again in the fork
    assert client.get(f"/api/investigations/{fork}").json()["status"] in {"awaiting_approval", "monitored"}
