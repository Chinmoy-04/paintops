"""Phase 13: the Helm chart's copies of the n8n and Grafana files stay equal to the
originals Compose uses (a chart can only read files inside its own folder)."""

from __future__ import annotations

from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
FILES = ROOT / "deploy" / "helm" / "paintops" / "files"

COPIES = [
    ("n8n/start.sh", "n8n/start.sh"),
    *[(f"n8n/workflows/{p.name}", f"n8n/workflows/{p.name}") for p in sorted((ROOT / "n8n" / "workflows").glob("*.json"))],
    *[
        (f"observability/grafana/dashboards/{p.name}", f"grafana/dashboards/{p.name}")
        for p in sorted((ROOT / "observability" / "grafana" / "dashboards").glob("*.json"))
    ],
    ("observability/grafana/provisioning/dashboards/paintops.yml", "grafana/dashboards-provider.yml"),
    ("observability/grafana/provisioning/datasources/prometheus.yml", "grafana/datasource.yml"),
]


@pytest.mark.parametrize(("original", "copy"), COPIES)
def test_chart_copy_matches_original(original: str, copy: str) -> None:
    assert (FILES / copy).read_bytes() == (ROOT / original).read_bytes(), (
        f"deploy/helm/paintops/files/{copy} differs from {original}: copy it again"
    )


def test_no_stale_copies() -> None:
    """A workflow or dashboard removed from the originals leaves the chart too."""
    workflows = {p.name for p in (FILES / "n8n" / "workflows").glob("*.json")}
    assert workflows == {p.name for p in (ROOT / "n8n" / "workflows").glob("*.json")}
    dashboards = {p.name for p in (FILES / "grafana" / "dashboards").glob("*.json")}
    # kubernetes.json exists only in the chart: its panels need the cluster's cAdvisor data.
    assert dashboards - {"kubernetes.json"} == {
        p.name for p in (ROOT / "observability" / "grafana" / "dashboards").glob("*.json")
    }
