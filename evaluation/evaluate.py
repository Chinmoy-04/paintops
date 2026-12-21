"""Evaluate the real PaintOps graph on labelled synthetic cases.

Each case gets a fresh database holding the seeded synthetic plant (telemetry,
maintenance, batches, background defects), plus any extra same-booth defects the case
asks for. The case's event then runs through the compiled LangGraph graph, exactly as
the API runs it, up to its first stop: `human_review` (paused for a person),
`record_observation` (monitor) or `record_invalid`. Nobody approves anything here.

    python evaluation/evaluate.py --mode demo   # scripted model, no GPU
    python evaluation/evaluate.py --gate        # demo mode, exit 1 below the required scores (CI)
    python evaluation/evaluate.py --mode llm    # the model at LLM_BASE_URL (vLLM)
    python evaluation/evaluate.py --mode llm --judge   # plus the LLM judge (judge.py)
    python evaluation/evaluate.py --mode llm --judge --model paintops-ft
        # Phase 12: the agents use the fine-tuned adapter; the judge stays on LLM_MODEL,
        # so both runs are scored by the same judge. Writes results/llm-paintops-ft.json.

The suite (Phase 8) has two layers:
  deterministic checks   route, severity, plan, SOP retrieved, citation check, tools called,
                         planted signal found, false alarms, identifiers no tool returned,
                         review pause
  retrieval (Phase 9)    evaluation/retrieval.py: recall@k, MRR, citation accuracy per
                         technique, and the knowledge graph on multi-hop cases
  LLM judge (--judge)    is each finding's hypothesis grounded in its tool results? 0 to 1

With LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY set, every case is traced to Langfuse
(environment "evaluation", one session per run) and its checks and judge scores are
attached to its trace as scores.

Each mode writes `evaluation/results/<mode>.json`; `evaluation/RESULTS.md` is
rewritten from whichever result files exist, so the two modes are reported side by
side but never mixed. SYNTHETIC DATA ONLY: scores say nothing about a real paint shop.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from statistics import mean
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
HERE = Path(__file__).resolve().parent
RESULTS_DIR = HERE / "results"
EVAL_DB = ROOT / "data" / "eval" / "eval.db"

# Tokens such as BOOTH-03, SOP-PAINT-002, BC-SILVER-455-L02-B: upper-case parts joined
# by hyphens, at least one digit. A finding that names one must have seen it.
IDENTIFIER = re.compile(r"\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b")
SIGNAL_CONFIDENCE = 0.5


def _model_tag() -> str:
    from app.services.llm import provider_name

    return provider_name()


def _configure(mode: str) -> None:
    """Point the app at the throwaway evaluation database before it is imported."""
    os.environ["DEMO_MODE"] = "true" if mode == "demo" else "false"
    os.environ["DATABASE_URL"] = f"sqlite:///{EVAL_DB.as_posix()}"
    # Keeps evaluation traces apart from the live ones in Langfuse.
    os.environ.setdefault("LANGFUSE_ENVIRONMENT", "evaluation")
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))


def load_cases(path: Path | None = None) -> list[dict[str, Any]]:
    return json.loads((path or HERE / "test_cases.json").read_text(encoding="utf-8"))["cases"]


def _fresh_plant(case: dict[str, Any]) -> dict[str, Any]:
    """New database with the seeded plant and the case's extra history; returns the event."""
    from app.config import get_settings
    from app.database.repository import create_inspection_event, fetch_telemetry
    from app.database.seed import PLANT_ID, WINDOW_END, booth_line, seed_plant
    from app.database.session import get_session_factory, init_db, reset_engine
    from app.schemas.event import InspectionEventCreate

    get_settings.cache_clear()
    reset_engine()
    EVAL_DB.parent.mkdir(parents=True, exist_ok=True)
    if EVAL_DB.exists():
        EVAL_DB.unlink()
    init_db()

    ts = WINDOW_END - timedelta(minutes=case["minutes_before_end"])
    booth = case["booth_id"]
    session = get_session_factory()()
    try:
        seed_plant(session)
        readings = fetch_telemetry(session, booth_id=booth, start=ts - timedelta(hours=1), end=ts)
        last = readings[-1] if readings else None
        event = {
            "event_id": f"QC-EVAL-{case['case_id']}",
            "timestamp": ts.isoformat() + "Z",
            "plant_id": PLANT_ID,
            "production_line": booth_line(booth) if last else "PAINT-LINE-01",
            "booth_id": booth,
            "body_id": f"CAR-EVAL-{case['case_id']}",
            "defect_type": case["defect_type"],
            "model_confidence": case["model_confidence"],
            "telemetry": (
                {
                    "booth_temperature_c": last.temperature_c,
                    "humidity_pct": last.humidity_pct,
                    "airflow_m_s": last.airflow_m_s,
                }
                if last
                else {}
            ),
            "source": "evaluation",
        }
        event.update(case.get("event_overrides") or {})
        if not case.get("invalid"):
            for i, minutes in enumerate(case.get("prior_same_defect_minutes") or []):
                prior = {
                    **event,
                    "event_id": f"{event['event_id']}-P{i}",
                    "body_id": f"{event['body_id']}-P{i}",
                    "timestamp": (ts - timedelta(minutes=minutes)).isoformat() + "Z",
                }
                create_inspection_event(session, InspectionEventCreate.model_validate(prior))
            create_inspection_event(session, InspectionEventCreate.model_validate(event))
        session.commit()
    finally:
        session.close()
    return event


def _run_graph(
    event: dict[str, Any], invalid: bool, *, case_id: str = "", mode: str = "demo", session_id: str = ""
) -> tuple[dict[str, Any], tuple[str, ...], int, str]:
    """Run the compiled graph to its first stop. Returns (state, next nodes, tickets in DB,
    trace id). The trace goes to Langfuse when tracing is on."""
    from langgraph.checkpoint.memory import MemorySaver
    from sqlalchemy import func, select

    from app.database.models import ActionTicket
    from app.database.repository import create_investigation
    from app.database.session import get_session_factory
    from app.graph.builder import build_graph
    from app.observability.ids import trace_id_for
    from app.observability.tracing import run_callbacks

    investigation_id = None
    thread_id = f"eval-{event['event_id']}"
    if not invalid:
        session = get_session_factory()()
        try:
            inv = create_investigation(session, event_id=event["event_id"])
            session.commit()
            investigation_id, thread_id = inv.investigation_id, inv.thread_id
        finally:
            session.close()

    graph = build_graph(checkpointer=MemorySaver())
    # An invalid event has no investigation; its event id names the trace instead.
    trace_key = investigation_id or event["event_id"]
    config = {
        "configurable": {"thread_id": thread_id},
        "callbacks": run_callbacks(trace_key),
        "metadata": {
            "langfuse_session_id": session_id,
            "langfuse_trace_name": f"evaluation {case_id}",
            "langfuse_tags": ["evaluation", f"mode:{mode}", f"case:{case_id}", f"model:{_model_tag()}"],
        },
        "run_name": "investigation",
    }
    graph.invoke(
        {"event": event, "investigation_id": investigation_id, "thread_id": thread_id, "errors": []},
        config=config,
    )
    snapshot = graph.get_state(config)
    session = get_session_factory()()
    try:
        tickets = session.scalar(select(func.count()).select_from(ActionTicket)) or 0
    finally:
        session.close()
    return dict(snapshot.values), tuple(snapshot.next), tickets, trace_id_for(trace_key)


def _text(finding: dict[str, Any]) -> str:
    return " ".join([finding.get("hypothesis") or "", *(finding.get("evidence") or [])])


def ungrounded_identifiers(finding: dict[str, Any], event: dict[str, Any]) -> list[str]:
    """Identifiers the finding states that neither the event nor any tool result contains."""
    seen = json.dumps(event, default=str) + json.dumps(
        [t.get("result") for t in finding.get("tool_calls") or []], default=str
    )
    return sorted({tok for tok in IDENTIFIER.findall(_text(finding)) if any(c.isdigit() for c in tok)} - set(
        IDENTIFIER.findall(seen)
    ))


def score_case(case: dict[str, Any], event: dict[str, Any], state: dict[str, Any], nxt: tuple[str, ...],
               tickets: int, seconds: float) -> dict[str, Any]:
    from app.graph.specialists import SPECS

    if state.get("errors"):
        route = "invalid"
    else:
        route = state.get("route")
    out: dict[str, Any] = {
        "case_id": case["case_id"],
        "expected_route": case["expected_route"],
        "route": route,
        "route_ok": route == case["expected_route"],
        "stopped_at": list(nxt),
        "tickets_in_db": tickets,
        "seconds": round(seconds, 2),
    }
    if route == "invalid" or case["expected_route"] == "invalid":
        return out

    # Phase 10: score the findings after the critic (one per specialist); the latest raw
    # finding is kept to measure what the critic changed.
    raw = {f["specialist"]: f for f in state.get("findings") or []}
    findings = {f["specialist"]: f for f in state.get("reviewed_findings") or raw.values()}
    severity = state.get("severity")
    out["severity"] = severity
    out["severity_ok"] = severity in case["expected_severity"]
    out["plan"] = state.get("specialists_planned") or []
    # The supervisor may add specialists but never remove one: the expected ones must all run.
    out["plan_ok"] = set(case["expected_specialists"]) <= set(out["plan"])
    out["specialists_added"] = (state.get("plan") or {}).get("added") or []
    out["second_round"] = (state.get("plan") or {}).get("second_round") or []
    critique = state.get("critique") or {}
    out["critic_sent_back"] = int(state.get("critique_round") or 0) > 1
    out["critic_lowered"] = sorted(critique.get("lowered") or {})

    expected_signals: dict[str, list[str]] = case.get("expected_signals") or {}
    specialists: dict[str, Any] = {}
    for name, f in findings.items():
        wanted = [step["name"] for step in SPECS[name].demo_script(event)]
        called = {t["name"] for t in f.get("tool_calls") or []}
        text = _text(f).lower().replace("_", " ")
        strong = f["status"] == "ok" and f["confidence"] >= SIGNAL_CONFIDENCE
        row: dict[str, Any] = {
            "status": f["status"],
            "confidence": f["confidence"],
            "tools_called": sorted(called),
            "tool_args": [{"name": t["name"], "args": t.get("args") or {}} for t in f.get("tool_calls") or []],
            "all_tools_called": set(wanted) <= called,
            "no_tools_called": not called,
            "ungrounded_ids": ungrounded_identifiers(f, event),
            "hypothesis": f["hypothesis"],
        }
        if name in expected_signals:
            keywords = [k.lower() for k in expected_signals[name]]
            row["signal_expected"] = keywords
            row["signal_found"] = strong and any(k in text for k in keywords)
        elif name != "history":
            # The history specialist (Phase 10) reports cross-booth patterns the cases do not
            # label, so it is not scored for signals or false alarms.
            row["false_alarm"] = strong
            before = raw.get(name, f)
            row["false_alarm_before_critic"] = before["status"] == "ok" and before["confidence"] >= SIGNAL_CONFIDENCE
        specialists[name] = row
    out["specialists"] = specialists

    refs = {r.get("doc_id") for r in state.get("sop_results") or []}
    out["sop_ids"] = sorted(str(r) for r in refs if r)
    out["sop_hit"] = bool(refs & set(case["expected_sop_ids"]))
    flags = (state.get("analysis") or {}).get("citation_flags") or []
    out["citations_removed"] = sum(bool(f.get("removed")) for f in flags)
    out["missing_docs_named"] = sum(not f.get("removed") for f in flags)

    if route == "action_required":
        draft = state.get("ticket_draft") or {}
        out["ticket_draft_complete"] = all(draft.get(k) for k in ("title", "description", "ticket_type", "priority"))
        out["paused_for_review"] = nxt == ("human_review",)
    return out


def _rate(values: list[bool]) -> float | None:
    return round(sum(values) / len(values), 4) if values else None


def summarise(rows: list[dict[str, Any]]) -> dict[str, Any]:
    valid = [r for r in rows if "specialists" in r]
    specs = [s for r in valid for s in r["specialists"].values()]
    signal_rows = [s for s in specs if "signal_expected" in s]
    quiet_rows = [s for s in specs if "false_alarm" in s]
    action = [r for r in valid if r["route"] == "action_required"]
    seconds = [r["seconds"] for r in rows]
    return {
        "cases": len(rows),
        "valid_cases": len(valid),
        "route_accuracy": _rate([r["route_ok"] for r in rows]),
        "severity_in_band": _rate([r["severity_ok"] for r in valid]),
        "plan_accuracy": _rate([r["plan_ok"] for r in valid]),
        "sop_hit_rate": _rate([r["sop_hit"] for r in valid]),
        "citations_removed": sum(r["citations_removed"] for r in valid),
        "missing_docs_named": sum(r["missing_docs_named"] for r in valid),
        "specialist_runs": len(specs),
        "failed_findings": sum(s["status"] == "failed" for s in specs),
        "all_tools_called_rate": _rate([s["all_tools_called"] for s in specs]),
        "no_tool_call_runs": sum(s["no_tools_called"] for s in specs),
        "signal_recall": _rate([s["signal_found"] for s in signal_rows]),
        "signals_expected": len(signal_rows),
        "false_alarm_rate": _rate([s["false_alarm"] for s in quiet_rows]),
        "false_alarm_rate_before_critic": _rate([s["false_alarm_before_critic"] for s in quiet_rows]),
        "specialists_added": sum(len(r["specialists_added"]) for r in valid),
        "second_rounds_planned": sum(bool(r["second_round"]) for r in valid),
        "critic_send_backs": sum(r["critic_sent_back"] for r in valid),
        "critic_lowered_findings": sum(len(r["critic_lowered"]) for r in valid),
        "quiet_checks": len(quiet_rows),
        "findings_with_ungrounded_ids": sum(bool(s["ungrounded_ids"]) for s in specs),
        "ticket_draft_complete": _rate([r["ticket_draft_complete"] for r in action]),
        "paused_for_review": _rate([r["paused_for_review"] for r in action]),
        "tickets_created_without_approval": sum(r["tickets_in_db"] for r in rows),
        **_judge_summary(specs),
        "seconds_mean": round(mean(seconds), 2) if seconds else None,
        "seconds_max": max(seconds) if seconds else None,
    }


def _judge_summary(specs: list[dict[str, Any]]) -> dict[str, Any]:
    verdicts = [s["judge"] for s in specs if "judge" in s]
    if not verdicts:
        return {}
    scores = [v["score"] for v in verdicts if v.get("score") is not None]
    return {
        "judged_findings": len(verdicts),
        "judge_groundedness_mean": round(mean(scores), 3) if scores else None,
        "judge_low_groundedness": sum(score < 0.5 for score in scores),
        "judge_no_facts": sum("score" in v and v["score"] is None for v in verdicts),
        "judge_errors": sum("error" in v for v in verdicts),
    }


def judge_case(row: dict[str, Any], state: dict[str, Any], model: Any) -> None:
    """Add the judge's verdict to each judgeable finding of a scored case, in place."""
    from evaluation.judge import judge_finding, judgeable

    for finding in state.get("findings") or []:
        name = finding["specialist"]
        if name in row.get("specialists", {}) and judgeable(finding):
            row["specialists"][name]["judge"] = judge_finding(finding, model)


def push_scores(row: dict[str, Any], trace_id: str) -> None:
    """Attach a case's checks and judge scores to its Langfuse trace (tracing must be on)."""
    from app.observability.tracing import get_langfuse

    client = get_langfuse()
    if client is None:
        return
    checks = {k: row[k] for k in ("route_ok", "severity_ok", "plan_ok", "sop_hit", "paused_for_review") if k in row}
    for name, ok in checks.items():
        client.create_score(trace_id=trace_id, name=name, value=1 if ok else 0, data_type="BOOLEAN")
    for specialist, s in (row.get("specialists") or {}).items():
        if s["ungrounded_ids"]:
            client.create_score(trace_id=trace_id, name="ungrounded_ids", value=len(s["ungrounded_ids"]),
                                data_type="NUMERIC", comment=f"{specialist}: {', '.join(s['ungrounded_ids'])}")
        verdict = s.get("judge") or {}
        if verdict.get("score") is not None:
            client.create_score(
                trace_id=trace_id, name="groundedness", value=verdict["score"], data_type="NUMERIC",
                comment=f"{specialist}: {verdict['reason']}",
                metadata={"specialist": specialist, "unsupported": verdict["unsupported"]},
            )


def evaluate(mode: str, cases: list[dict[str, Any]], *, judge: bool = False) -> dict[str, Any]:
    """Run every case in `mode` and return {mode, model, summary, cases}. Configure first."""
    from app.config import get_settings
    from app.rag.index import build_sop_index
    from app.services.llm import provider_name
    from evaluation.judge import make_judge_model

    get_settings.cache_clear()
    build_sop_index(force=False)
    ran_at = datetime.now(UTC).replace(microsecond=0).isoformat()
    session_id = f"evaluation {mode} {ran_at}"
    judge_model = make_judge_model() if judge else None
    rows = []
    for case in cases:
        event = _fresh_plant(case)
        started = time.perf_counter()
        state, nxt, tickets, trace_id = _run_graph(
            event, bool(case.get("invalid")), case_id=case["case_id"], mode=mode, session_id=session_id
        )
        row = score_case(case, event, state, nxt, tickets, time.perf_counter() - started)
        row["trace_id"] = trace_id
        if judge_model is not None:
            judge_case(row, state, judge_model)
        push_scores(row, trace_id)
        rows.append(row)
        print(f"{case['case_id']:>6}  {row['route'] or '-':<16} {'ok' if row['route_ok'] else 'WRONG':<5} "
              f"{row['seconds']:>6.1f}s", flush=True)
    result = {
        "mode": mode,
        "model": provider_name(),
        "ran_at": ran_at,
        "summary": summarise(rows),
        "cases": rows,
    }
    if judge:
        result["judge_model"] = get_settings().llm_model
    return result


METRIC_LABELS = [
    ("cases", "Cases (valid + invalid)"),
    ("route_accuracy", "Route accuracy"),
    ("severity_in_band", "Severity in expected band"),
    ("plan_accuracy", "Specialist plan correct"),
    ("sop_hit_rate", "Expected SOP retrieved"),
    ("citations_removed", "Citations removed by the citation check"),
    ("missing_docs_named", "Findings naming a document that does not exist"),
    ("specialist_runs", "Specialist runs"),
    ("failed_findings", "Failed findings"),
    ("all_tools_called_rate", "Specialist called all its tools"),
    ("no_tool_call_runs", "Specialist called no tool"),
    ("signal_recall", "Planted signal found"),
    ("false_alarm_rate", "False alarm (signal where none planted)"),
    ("false_alarm_rate_before_critic", "False alarm before the critic"),
    ("specialists_added", "Specialists added by the supervisor"),
    ("second_rounds_planned", "Cases with a second round asked by the supervisor"),
    ("critic_send_backs", "Cases the critic sent back"),
    ("critic_lowered_findings", "Findings whose confidence the critic lowered"),
    ("findings_with_ungrounded_ids", "Findings naming an id no tool returned"),
    ("ticket_draft_complete", "Ticket draft complete"),
    ("paused_for_review", "Paused for human review"),
    ("tickets_created_without_approval", "Tickets created without approval"),
    ("judged_findings", "Findings judged (LLM judge)"),
    ("judge_groundedness_mean", "Groundedness, judge's mean score (0-1)"),
    ("judge_low_groundedness", "Findings the judge scored below 0.5"),
    ("judge_no_facts", "Findings with no factual claim to judge"),
    ("judge_errors", "Judge gave no valid verdict"),
    ("seconds_mean", "Seconds per case (mean)"),
    ("seconds_max", "Seconds per case (max)"),
]


# Phase 14: what CI requires of a demo-mode run (--gate). The scripted model is
# deterministic, so anything below these is a change in the graph, tools or retrieval.
GATE = {
    "route_accuracy": 1.0,
    "severity_in_band": 1.0,
    "plan_accuracy": 1.0,
    "sop_hit_rate": 1.0,
    "all_tools_called_rate": 1.0,
    "signal_recall": 1.0,
    "ticket_draft_complete": 1.0,
    "paused_for_review": 1.0,
    "false_alarm_rate": 0.0,
    "failed_findings": 0,
    "missing_docs_named": 0,
    "findings_with_ungrounded_ids": 0,
    "tickets_created_without_approval": 0,
}


def gate_failures(summary: dict[str, Any]) -> list[str]:
    return [f"{key}: {summary.get(key)} (required {want})" for key, want in GATE.items() if summary.get(key) != want]


def write_report() -> Path:
    """Rewrite RESULTS.md from the result files present, one column per mode."""
    results = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(RESULTS_DIR.glob("*.json"))]
    def column(r: dict[str, Any]) -> str:
        via = ", equipment over A2A" if r.get("equipment_mode") == "a2a" else ""
        judged = f", judged by `{r['judge_model']}`" if r.get("judge_model") else ""
        return f"{r['mode']} (`{r['model']}`{via}{judged})"

    head = "| Metric | " + " | ".join(column(r) for r in results) + " |"
    lines = [
        "# Evaluation results",
        "",
        "Written by `python evaluation/evaluate.py --mode demo|llm [--judge]`; do not edit by hand.",
        "Each mode is a separate run over the same labelled cases (`test_cases.json`).",
        "SYNTHETIC DATA ONLY: these numbers describe the demo plant, not a real paint shop.",
        "",
        head,
        "|---|" + "---|" * len(results),
    ]
    for key, label in METRIC_LABELS:
        cells = []
        for r in results:
            value = r["summary"].get(key)
            cells.append("—" if value is None else f"{value:.0%}" if isinstance(value, float) and key.endswith(
                ("accuracy", "rate", "band", "complete", "review", "recall")) else str(value))
        lines.append(f"| {label} | " + " | ".join(cells) + " |")
    lines += ["", "Runs: " + "; ".join(f"{column(r)} at {r['ran_at']}" for r in results), ""]
    out = HERE / "RESULTS.md"
    out.write_text("\n".join(lines), encoding="utf-8")
    return out


def _llm_reachable() -> str | None:
    import httpx

    from app.config import get_settings

    url = get_settings().llm_base_url.rstrip("/") + "/models"
    try:
        httpx.get(url, timeout=5).raise_for_status()
    except Exception as exc:  # noqa: BLE001
        return f"No model server at {url} ({type(exc).__name__}). Start vLLM first (see README)."
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--mode", choices=["demo", "llm"], default="demo")
    parser.add_argument("--only", nargs="*", help="Run only these case ids")
    parser.add_argument("--judge", action="store_true", help="Score groundedness with the LLM judge (needs LLM_BASE_URL)")
    parser.add_argument("--model", help="Phase 12: the model the agents use (e.g. paintops-ft); the judge keeps LLM_MODEL")
    parser.add_argument("--gate", action="store_true", help="CI: exit 1 when a demo-mode score is below GATE; writes no files")
    args = parser.parse_args()
    if args.gate and (args.mode != "demo" or args.only):
        parser.error("--gate checks a full demo-mode run")

    _configure(args.mode)
    if args.model:
        from app.services.llm import set_default_model

        set_default_model(args.model)
    if (args.mode == "llm" or args.judge) and (problem := _llm_reachable()):
        sys.exit(problem)
    from app.observability.tracing import init_tracing, shutdown_tracing

    if init_tracing():
        print("Tracing every case to Langfuse (environment: evaluation).")
    cases = load_cases()
    if args.only:
        cases = [c for c in cases if c["case_id"] in set(args.only)]
    equipment_mode = os.environ.get("EQUIPMENT_MODE", "local")
    if equipment_mode == "a2a":
        # Phase 7A: the MAF equipment agent and the data endpoints it reads, in this
        # process, so they follow the fresh database of every case.
        from agents.equipment_maf.local_stack import local_a2a_stack

        with local_a2a_stack():
            result = evaluate(args.mode, cases, judge=args.judge)
    else:
        result = evaluate(args.mode, cases, judge=args.judge)
    shutdown_tracing()  # sends the buffered spans and scores
    result["equipment_mode"] = equipment_mode
    print(json.dumps(result["summary"], indent=2))
    if args.gate:
        if failures := gate_failures(result["summary"]):
            sys.exit("Evaluation gate FAILED\n  " + "\n  ".join(failures))
        print("Evaluation gate passed")
        return
    if args.only:
        print("Partial run (--only): result files not written.")
        return
    RESULTS_DIR.mkdir(exist_ok=True)
    out = RESULTS_DIR / (f"{args.mode}-{args.model.replace('/', '_')}.json" if args.model else f"{args.mode}.json")
    out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"Wrote {out.relative_to(ROOT)} and {write_report().relative_to(ROOT)}")


if __name__ == "__main__":
    main()
