"""Phase 8: ids, JSON logs, /metrics and exemplars, tracing switches, the LLM judge's checks."""

from __future__ import annotations

import json
import logging
import uuid

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, LLMResult
from prometheus_client import REGISTRY

from app.config import get_settings
from app.database.session import init_db, reset_engine
from app.graph.builder import reset_compiled_graph
from app.main import app
from app.observability import tracing
from app.observability.ids import bind_investigation, trace_id_for
from app.observability.logs import JsonFormatter
from app.observability.metrics import node_label, usage_of
from evaluation.judge import Claim, Claims, judge_finding, verify

KEY = {"X-PaintOps-Key": "paintops-dev-key"}
OPENMETRICS = {"Accept": "application/openmetrics-text; version=1.0.0"}


@pytest.fixture
def client():
    reset_compiled_graph()
    reset_engine()
    init_db()
    with TestClient(app) as c:
        yield c
    reset_compiled_graph()


def run_to_pause(client: TestClient, payload: dict) -> str:
    """Three same-booth orange peel events; the third recurs, so it pauses for review."""
    investigation_id = ""
    for i, ts in enumerate(["2026-10-30T08:55:00Z", "2026-10-30T09:05:00Z", "2026-10-30T09:15:00Z"]):
        r = client.post("/api/events", json=dict(payload, event_id=f"QC-OBS-{i}", body_id=f"CAR-{i}", timestamp=ts), headers=KEY)
        assert r.status_code == 202, r.text
        investigation_id = r.json()["investigation_id"]
        with client.stream("GET", f"/api/investigations/{investigation_id}/stream") as stream:
            for _ in stream.iter_lines():
                pass
    assert client.get(f"/api/investigations/{investigation_id}").json()["status"] == "awaiting_approval"
    return investigation_id


def sample(name: str, labels: dict[str, str]) -> float:
    return REGISTRY.get_sample_value(name, labels) or 0.0


# -- ids and logs ---------------------------------------------------------------


def test_trace_id_is_the_investigation_uuid_without_dashes() -> None:
    inv = str(uuid.uuid4())
    assert trace_id_for(inv) == inv.replace("-", "")
    other = trace_id_for("QC-EVAL-I01")
    assert len(other) == 32 and int(other, 16) >= 0 and other == trace_id_for("QC-EVAL-I01")


def test_json_log_lines_carry_investigation_and_trace_id() -> None:
    formatter = JsonFormatter()

    def line(msg: str, **extra) -> dict:
        record = logging.LogRecord("app.test", logging.INFO, __file__, 1, msg, (), None)
        for key, value in extra.items():
            setattr(record, key, value)
        return json.loads(formatter.format(record))

    assert "investigation_id" not in line("outside a run")
    inv = str(uuid.uuid4())
    with bind_investigation(inv):
        out = line("run finished", status="approved")
    assert out["msg"] == "run finished" and out["level"] == "INFO" and out["ts"].endswith("Z")
    assert out["investigation_id"] == inv and out["trace_id"] == inv.replace("-", "")
    assert out["status"] == "approved"


# -- metrics --------------------------------------------------------------------


def test_node_label_names_subgraph_nodes_after_their_specialist() -> None:
    assert node_label({"langgraph_node": "synthesise", "langgraph_checkpoint_ns": "synthesise:abc"}) == "synthesise"
    nested = {"langgraph_node": "tools", "langgraph_checkpoint_ns": "process_agent:1|tools:2"}
    assert node_label(nested) == "process_agent.tools"
    assert node_label({}) is None


def test_token_usage_is_read_from_the_model_reply() -> None:
    reply = AIMessage(content="ok", usage_metadata={"input_tokens": 120, "output_tokens": 30, "total_tokens": 150})
    assert usage_of(LLMResult(generations=[[ChatGeneration(message=reply)]])) == (120, 30)
    assert usage_of(LLMResult(generations=[[ChatGeneration(message=AIMessage(content="x"))]])) == (0, 0)


def test_a_run_is_measured_and_exemplars_name_its_trace(client: TestClient, sample_event_payload: dict) -> None:
    before_runs = sample("paintops_runs_total", {"mode": "start", "status": "awaiting_approval"})
    before_tools = sample("paintops_tool_calls_total", {"specialist": "environment", "tool": "get_telemetry_window", "outcome": "ok"})

    investigation_id = run_to_pause(client, sample_event_payload)

    steps = client.get(f"/api/investigations/{investigation_id}/steps").json()
    finished = next(s for s in steps if s["kind"] == "run_finished")["payload"]
    assert finished["trace_id"] == investigation_id.replace("-", "")
    assert finished["duration_s"] > 0 and finished["model_calls"] > 0
    assert finished["prompt_tokens"] == 0  # the scripted demo model reports no tokens

    assert sample("paintops_runs_total", {"mode": "start", "status": "awaiting_approval"}) == before_runs + 1
    tools_now = sample("paintops_tool_calls_total", {"specialist": "environment", "tool": "get_telemetry_window", "outcome": "ok"})
    assert tools_now == before_tools + 3  # one call in each of the three runs
    assert sample("paintops_node_duration_seconds_count", {"node": "synthesise"}) >= 1
    assert sample("paintops_node_duration_seconds_count", {"node": "process_agent.tools"}) >= 1

    text = client.get("/metrics").text
    assert 'paintops_investigations{severity="high",status="awaiting_approval"} 1.0' in text
    assert 'paintops_inspection_events{booth="BOOTH-03",defect_type="orange_peel"} 3.0' in text
    assert "paintops_runs_in_progress 0.0" in text

    open_metrics = client.get("/metrics", headers=OPENMETRICS)
    assert open_metrics.headers["content-type"].startswith("application/openmetrics-text")
    assert f'# {{trace_id="{investigation_id.replace("-", "")}"}}' in open_metrics.text


def test_review_decision_records_the_approval_wait(client: TestClient, sample_event_payload: dict) -> None:
    before = sample("paintops_approval_wait_seconds_count", {"decision": "approved"})
    investigation_id = run_to_pause(client, sample_event_payload)
    r = client.post(f"/api/investigations/{investigation_id}/decision", json={"decision": "approved", "reviewer": "QA lead"})
    assert r.status_code == 200, r.text
    assert sample("paintops_approval_wait_seconds_count", {"decision": "approved"}) == before + 1
    assert sample("paintops_runs_total", {"mode": "resume", "status": "approved"}) >= 1


def test_health_checks_the_database(client: TestClient) -> None:
    body = client.get("/health").json()
    assert body["status"] == "ok" and body["database"] == "ok"


# -- tracing switches -----------------------------------------------------------


def test_tracing_is_off_without_keys() -> None:
    assert not tracing.init_tracing()
    assert tracing.run_callbacks(str(uuid.uuid4())) == []
    assert tracing.trace_url(str(uuid.uuid4())) is None


def test_trace_url_opens_the_investigation_in_langfuse(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LANGFUSE_PUBLIC_KEY", "pk-lf-test")
    monkeypatch.setenv("LANGFUSE_PUBLIC_URL", "http://localhost:3000/")
    get_settings.cache_clear()
    inv = str(uuid.uuid4())
    assert tracing.trace_url(inv) == f"http://localhost:3000/project/paintops/traces/{inv.replace('-', '')}"
    get_settings.cache_clear()


def test_trace_metadata_names_the_trace_and_session() -> None:
    inv = str(uuid.uuid4())
    meta = tracing.run_metadata(inv, mode="resume")
    assert meta["langfuse_session_id"] == inv and meta["langfuse_trace_name"] == "investigation"
    assert "run:resume" in meta["langfuse_tags"]


def test_remote_agent_adopts_the_callers_trace() -> None:
    """The equipment agent's middleware makes the caller's `traceparent` the current span."""
    from opentelemetry import trace
    from starlette.applications import Starlette
    from starlette.middleware import Middleware
    from starlette.responses import JSONResponse
    from starlette.routing import Route

    from agents.equipment_maf.server import TraceContextMiddleware

    async def seen(_request):
        ctx = trace.get_current_span().get_span_context()
        return JSONResponse({"trace_id": format(ctx.trace_id, "032x"), "parent": format(ctx.span_id, "016x")})

    agent = Starlette(routes=[Route("/", seen)], middleware=[Middleware(TraceContextMiddleware)])
    inv = str(uuid.uuid4())
    header = f"00-{trace_id_for(inv)}-00f067aa0ba902b7-01"
    with TestClient(agent) as c:
        body = c.get("/", headers={"traceparent": header}).json()
    assert body == {"trace_id": trace_id_for(inv), "parent": "00f067aa0ba902b7"}


# -- the LLM judge's checks (no model needed) -------------------------------------

FINDING = {
    "specialist": "equipment",
    "status": "ok",
    "hypothesis": "Spray nozzle at BOOTH-03 overdue.",
    "evidence": [],
    "tool_calls": [
        {"name": "get_maintenance_history", "args": {"booth_id": "BOOTH-03"},
         "result": {"entries": [{"component": "spray_nozzle", "action": "cleaned", "days_ago": 12.1,
                                 "ts": "2026-10-18T10:00:00"}]}},
        {"name": "get_booth_defect_mix", "args": {"booth_id": "BOOTH-03", "hours": 24}, "result": {"counts": {"orange_peel": 5}}},
        {"name": "get_telemetry_window", "args": {"booth_id": "BOOTH-03"},
         "result": {"humidity_pct": {"mean": 50.16, "last_hour_mean": 70.32}, "airflow_m_s": {"delta": -0.28},
                    "filter_dp_pa": {"mean": 256.46, "last_hour_mean": 266.76}}},
        {"name": "get_telemetry_baseline", "args": {"booth_id": "BOOTH-03"}, "result": {"filter_dp_pa": {"mean": 165.26}}},
    ],
}
HUMIDITY = ["humidity_pct last_hour_mean: 70.32", "humidity_pct mean: 50.16"]


@pytest.mark.parametrize(
    ("claim", "quotes", "ok"),
    [
        ("The spray nozzle at BOOTH-03 was cleaned 12.1 days ago.", ["spray_nozzle cleaned 12.1 days ago"], True),
        ("5 orange peel defects in 24 hours.", ['counts: {"orange_peel": 5}'], True),
        ("Nozzle cleaned 12 days ago.", ["spray_nozzle days_ago: 12.1"], True),  # rounded
        ("Spray nozzle cleaned 12.1 days ago.", ["spray_nozzle: cleaned recently 12.1 days ago"], True),  # 1 loose word
        ("Humidity up 20.16% on the baseline.", HUMIDITY, True),  # difference
        ("Humidity up 40% on the baseline.", HUMIDITY, True),  # percent change, rounded
        ("Airflow down 0.28 m/s.", ["airflow_m_s delta: -0.28"], True),  # negative in the results
        ("Filter dp up 101.5 Pa on the baseline.", ["filter_dp_pa last_hour_mean: 266.76", "filter_dp_pa mean: 256.46"],
         True),  # the baseline's filter_dp_pa mean (165.26) is the same key in the other result
        ("The batch started 12.1 hours earlier.", ["spray_nozzle days_ago: 12.1", "hours_since_start: 12.1"], False),  # 2nd quote in no result
        ("Nozzle cleaning was 12.1 days ago.", ["spray_nozzle cleaned 12.1"], True),  # cleaning ~ cleaned
        ("Humidity up 25% on the baseline.", HUMIDITY, False),  # no calculation gives 25
        ("Humidity up 20.16%.", ["humidity_pct mean: 50.16"], False),  # one operand not quoted
        ("The robot arm failed calibration.", ["robot arm failed calibration"], False),  # words not in the results
        ("Nozzle cleaned 12.1 days ago.", ["spray_nozzle cleaned by robot 12.1 days"], False),  # 2 of 6 words loose
        ("The nozzle was cleaned 30 days ago.", ["spray_nozzle cleaned"], False),  # 30 is in no result
        ("The nozzle was cleaned 30 days ago.", ["spray_nozzle ts: 2026-10-18"], False),  # date parts are no numbers
        ("Nozzle cleaned 12.1 days ago, arm failed.", ["spray_nozzle days_ago 12.1", "robot_arm failed 2"], False),
        ("The booth fan failed.", ["NONE"], False),
        ("Orange peel dominates.", ["booth_id"], False),  # too short to prove anything
        ("Orange peel dominates.", [json.dumps(FINDING["tool_calls"])], False),  # a whole result pasted in
        ("The robot arm failed.", ["spray_nozzle cleaned 12.1"], False),  # quote shares no word with the claim
    ],
)
def test_judge_counts_a_claim_only_when_its_quotes_check_out(claim: str, quotes: list[str], ok: bool) -> None:
    result = verify(Claims(claims=[Claim(claim=claim, quotes=quotes)]), FINDING)
    assert result["score"] == (1.0 if ok else 0.0)


def test_judge_leaves_conclusions_and_advice_out_of_the_score() -> None:
    nozzle = Claim(claim="Nozzle cleaned 12.1 days ago.", quotes=["spray_nozzle cleaned 12.1"])
    advice = [Claim(claim="No material batch anomaly found at BOOTH-03", quotes=["NONE"]),
              Claim(claim="Possible process contribution: follow the SOP checks", quotes=["NONE"])]
    result = verify(Claims(claims=[nozzle, *advice]), FINDING)
    assert result["score"] == 1.0 and result["claims"] == 1 and result["left_out"] == 2
    assert verify(Claims(claims=advice), FINDING)["score"] is None
    # "Nothing" opens a conclusion; "Nozzle" (a fact) does not, though it starts with "No".
    assert verify(Claims(claims=[Claim(claim="Nozzle wear invented.", quotes=["NONE"])]), FINDING)["score"] == 0.0


def test_judge_scores_the_share_of_supported_claims_and_takes_the_first_repeated_key() -> None:
    class Model:
        def invoke(self, _messages):
            return AIMessage(content=(
                '{"claims": [{"claim": "Nozzle cleaned 12.1 days ago.", "quotes": ["spray_nozzle cleaned 12.1"], '
                '"quotes": ["Nozzle cleaned 12.1 days ago."]}, {"claim": "The booth fan failed.", "quotes": "NONE"}]}'
            ))

    verdict = judge_finding(FINDING, Model())
    assert verdict["score"] == 0.5 and verdict["unsupported"] == ["The booth fan failed."]


def test_judge_reads_a_bare_list_of_claims_and_shows_results_without_double_quotes() -> None:
    class Model:
        prompt = ""

        def invoke(self, messages):
            Model.prompt = messages[-1].content
            return AIMessage(content='```json\n[{"claim": "Nozzle cleaned 12.1 days ago.", "quotes": ["spray_nozzle 12.1"]}]\n```')

    assert judge_finding(FINDING, Model())["score"] == 1.0
    assert "result={entries: [{component: spray_nozzle" in Model.prompt


def test_observability_endpoint_summarises_runs_from_the_database(client: TestClient, sample_event_payload: dict) -> None:
    investigation_id = run_to_pause(client, sample_event_payload)
    client.post(f"/api/investigations/{investigation_id}/decision", json={"decision": "approved", "reviewer": "QA lead"})

    body = client.get("/api/observability").json()
    assert body["runs_measured"] == 4  # three starts and one resume
    assert body["latency"]["start_runs"] == 3 and body["latency"]["p95_s"] >= body["latency"]["p50_s"] > 0
    assert body["model"]["name"] == "demo_scripted" and body["model"]["calls"] > 0
    assert body["cost"] == {"per_1k_tokens": 0.0, "estimated": 0.0}
    assert body["tracing"] is False and body["links"]["langfuse"] is None
    row = next(r for r in body["investigations"] if r["investigation_id"] == investigation_id)
    assert row["runs"] == 2 and row["status"] == "approved" and row["booth_id"] == "BOOTH-03"
    assert row["trace_id"] == investigation_id.replace("-", "") and row["trace_url"] is None
    detail = client.get(f"/api/investigations/{investigation_id}").json()
    assert detail["trace_id"] == row["trace_id"]
