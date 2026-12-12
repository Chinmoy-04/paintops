"""Phase 7: the evaluation runs the real graph and scores it (demo mode, a few cases)."""

from __future__ import annotations

from pathlib import Path

import pytest

from evaluation import evaluate as ev


def test_cases_file_is_labelled() -> None:
    cases = ev.load_cases()
    assert len(cases) >= 40
    assert len({c["case_id"] for c in cases}) == len(cases)
    for case in cases:
        assert case["expected_route"] in {"monitor", "action_required", "invalid"}
        if not case.get("invalid"):
            assert case["expected_severity"] and case["expected_sop_ids"] and case["expected_specialists"]
            assert set(case["expected_signals"]) <= set(case["expected_specialists"])


def test_demo_evaluation_scores_the_graph(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db = tmp_path / "eval.db"
    monkeypatch.setattr(ev, "EVAL_DB", db)
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db.as_posix()}")
    wanted = {"P01", "P06", "H05", "R01", "I01"}
    cases = [c for c in ev.load_cases() if c["case_id"] in wanted]

    result = ev.evaluate("demo", cases)

    s = result["summary"]
    assert result["model"] == "demo_scripted"
    assert s["cases"] == 5 and s["valid_cases"] == 4
    for key in ("route_accuracy", "severity_in_band", "plan_accuracy", "sop_hit_rate", "signal_recall",
                "all_tools_called_rate", "ticket_draft_complete", "paused_for_review"):
        assert s[key] == 1.0, key
    assert s["false_alarm_rate"] == 0.0
    assert s["tickets_created_without_approval"] == 0
    by_id = {r["case_id"]: r for r in result["cases"]}
    assert by_id["P01"]["stopped_at"] == ["human_review"]
    assert by_id["I01"]["route"] == "invalid"


def test_ungrounded_identifier_is_caught() -> None:
    event = {"booth_id": "BOOTH-05", "event_id": "QC-1"}
    finding = {
        "hypothesis": "Batch BC-SILVER-455-L02-C at BOOTH-05 may be low viscosity.",
        "evidence": ["BOOTH-05 batch BC-SILVER-455-L02-B started 6 h ago"],
        "tool_calls": [{"name": "get_active_material_batch", "result": {"batch": {"batch_id": "BC-SILVER-455-L02-B"}}}],
    }
    assert ev.ungrounded_identifiers(finding, event) == ["BC-SILVER-455-L02-C"]


def test_demo_scores_are_the_same_with_the_equipment_agent_over_a2a(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, a2a_stack_url: str
) -> None:
    db = tmp_path / "eval.db"
    monkeypatch.setattr(ev, "EVAL_DB", db)
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db.as_posix()}")
    monkeypatch.setenv("EQUIPMENT_A2A_URL", a2a_stack_url)
    # The equipment specialist runs in all four: it finds a signal in P01, P06, R01 and none in H05.
    cases = [c for c in ev.load_cases() if c["case_id"] in {"P01", "P06", "H05", "R01"}]

    def summary(mode: str) -> dict:
        monkeypatch.setenv("EQUIPMENT_MODE", mode)
        s = dict(ev.evaluate("demo", cases)["summary"])
        return {k: v for k, v in s.items() if not k.startswith("seconds")}

    assert summary("a2a") == summary("local")
