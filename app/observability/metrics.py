"""Prometheus metrics, served at GET /metrics.

Two kinds:
- **Counted as things happen** (counters and histograms, reset when the API restarts):
  runs, node latency, tool calls, model calls and tokens, approval wait. Latency
  histograms carry the run's trace id as an *exemplar*, so a dot on a Grafana latency
  panel opens that investigation's trace.
- **Read from the database at every scrape** (`PlantCollector`): investigations by status
  and severity, inspection events by booth and defect, tickets, the latest booth
  readings. These survive restarts because the database does.

No metric has an investigation id as a label: one series per investigation would grow
without limit. Ids live in exemplars, traces and logs.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable, Iterator
from typing import Any
from uuid import UUID

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.outputs import LLMResult
from prometheus_client import REGISTRY, Counter, Gauge, Histogram
from prometheus_client.core import GaugeMetricFamily
from prometheus_client.registry import Collector
from sqlalchemy import func, select

logger = logging.getLogger(__name__)

FAST = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120)

RUNS = Counter("paintops_runs_total", "Graph runs finished, by mode (start/resume) and resulting status", ["mode", "status"])
RUN_SECONDS = Histogram("paintops_run_duration_seconds", "Wall time of one graph run", ["mode"], buckets=FAST)
NODE_SECONDS = Histogram(
    "paintops_node_duration_seconds",
    "Wall time of one node; specialist inner nodes are named <specialist>_agent.<node>",
    ["node"],
    buckets=FAST,
)
TOOL_CALLS = Counter("paintops_tool_calls_total", "Specialist tool calls, by outcome (ok/error)", ["specialist", "tool", "outcome"])
LLM_CALLS = Counter("paintops_llm_calls_total", "Chat model calls", ["model"])
LLM_SECONDS = Histogram("paintops_llm_call_duration_seconds", "Wall time of one chat model call", ["model"], buckets=FAST)
LLM_TOKENS = Counter("paintops_llm_tokens_total", "Tokens reported by the model server", ["model", "kind"])
APPROVAL_WAIT = Histogram(
    "paintops_approval_wait_seconds",
    "Time from the pause at human_review to the reviewer's decision",
    ["decision"],
    buckets=(10, 30, 60, 300, 900, 1800, 3600, 4 * 3600, 12 * 3600, 24 * 3600, 72 * 3600),
)
RUNS_IN_PROGRESS = Gauge("paintops_runs_in_progress", "Graph runs executing now (the run queue)")


def exemplar(trace_id: str | None) -> dict[str, str] | None:
    return {"trace_id": trace_id} if trace_id else None


def node_label(metadata: dict[str, Any]) -> str | None:
    """'synthesise', or 'process_agent.tools' inside a specialist subgraph."""
    node = metadata.get("langgraph_node")
    if not node:
        return None
    namespace = str(metadata.get("langgraph_checkpoint_ns") or "")
    parts = namespace.split("|")
    if len(parts) > 1:
        return f"{parts[0].split(':', 1)[0]}.{node}"
    return str(node)


class RunMetrics(BaseCallbackHandler):
    """LangChain callback for one graph run: times nodes and model calls, counts tokens.

    LangGraph reports every node as a chain whose name is the node's name (routing
    functions and the subgraph wrapper are chains too, under other names, and are
    skipped). Chat models report start and end, with token usage at the end.
    """

    def __init__(self, model: str, trace_id: str | None = None) -> None:
        self.model = model
        self.trace_id = trace_id
        self._started: dict[UUID, tuple[str, float]] = {}
        self._lock = threading.Lock()
        self.model_calls = 0
        self.prompt_tokens = 0
        self.completion_tokens = 0

    # nodes
    def on_chain_start(self, serialized: Any, inputs: Any, *, run_id: UUID, metadata: dict[str, Any] | None = None,
                       **kwargs: Any) -> None:
        metadata = metadata or {}
        if kwargs.get("name") and kwargs.get("name") == metadata.get("langgraph_node"):
            label = node_label(metadata)
            if label:
                self._started[run_id] = (label, time.perf_counter())

    def _end_node(self, run_id: UUID) -> None:
        started = self._started.pop(run_id, None)
        if started:
            label, t0 = started
            NODE_SECONDS.labels(node=label).observe(time.perf_counter() - t0, exemplar=exemplar(self.trace_id))

    def on_chain_end(self, outputs: Any, *, run_id: UUID, **kwargs: Any) -> None:
        self._end_node(run_id)

    def on_chain_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        # A pause for review (GraphInterrupt) also ends here; the node did run.
        self._end_node(run_id)

    # model calls
    def on_chat_model_start(self, serialized: Any, messages: Any, *, run_id: UUID, **kwargs: Any) -> None:
        self._started[run_id] = ("llm", time.perf_counter())

    def on_llm_end(self, response: LLMResult, *, run_id: UUID, **kwargs: Any) -> None:
        started = self._started.pop(run_id, None)
        LLM_CALLS.labels(model=self.model).inc()
        if started:
            LLM_SECONDS.labels(model=self.model).observe(time.perf_counter() - started[1], exemplar=exemplar(self.trace_id))
        prompt, completion = usage_of(response)
        if prompt:
            LLM_TOKENS.labels(model=self.model, kind="prompt").inc(prompt)
        if completion:
            LLM_TOKENS.labels(model=self.model, kind="completion").inc(completion)
        with self._lock:
            self.model_calls += 1
            self.prompt_tokens += prompt
            self.completion_tokens += completion

    def on_llm_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        self._started.pop(run_id, None)

    def summary(self) -> dict[str, int]:
        return {
            "model_calls": self.model_calls,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
        }


def usage_of(response: LLMResult) -> tuple[int, int]:
    """(prompt, completion) tokens of one model call; (0, 0) when the model reports none."""
    for generations in response.generations:
        for generation in generations:
            usage = getattr(getattr(generation, "message", None), "usage_metadata", None)
            if usage:
                return int(usage.get("input_tokens") or 0), int(usage.get("output_tokens") or 0)
    token_usage = (response.llm_output or {}).get("token_usage") or {}
    return int(token_usage.get("prompt_tokens") or 0), int(token_usage.get("completion_tokens") or 0)


class PlantCollector(Collector):
    """Gauges read from the database when Prometheus scrapes (every 15 s)."""

    def __init__(self, session_factory: Callable[[], Any]) -> None:
        self._session_factory = session_factory

    def collect(self) -> Iterator[GaugeMetricFamily]:
        from app.database.models import ActionTicket, InspectionEvent, Investigation, TelemetryReading

        try:
            session = self._session_factory()()
        except Exception:  # noqa: BLE001  (no database: report nothing rather than fail the scrape)
            logger.exception("metrics: cannot open a database session")
            return
        try:
            investigations = GaugeMetricFamily(
                "paintops_investigations", "Investigations in the database, by status and severity", labels=["status", "severity"]
            )
            for status, severity, n in session.execute(
                select(Investigation.status, Investigation.severity, func.count())
                .where(Investigation.parent_investigation_id.is_(None))  # forks are what-if runs
                .group_by(Investigation.status, Investigation.severity)
            ).all():
                investigations.add_metric([str(status), str(severity or "none")], n)

            events = GaugeMetricFamily(
                "paintops_inspection_events", "Inspection events in the database, by booth and defect", labels=["booth", "defect_type"]
            )
            for booth, defect, n in session.execute(
                select(InspectionEvent.booth_id, InspectionEvent.defect_type, func.count()).group_by(
                    InspectionEvent.booth_id, InspectionEvent.defect_type
                )
            ).all():
                events.add_metric([str(booth), str(defect)], n)

            tickets = GaugeMetricFamily("paintops_tickets", "Action tickets, by status and priority", labels=["status", "priority"])
            for status, priority, n in session.execute(
                select(ActionTicket.status, ActionTicket.priority, func.count()).group_by(
                    ActionTicket.status, ActionTicket.priority
                )
            ).all():
                tickets.add_metric([str(status), str(priority)], n)

            readings = GaugeMetricFamily(
                "paintops_booth_reading", "Latest synthetic telemetry reading per booth", labels=["booth", "measure"]
            )
            latest = (
                select(TelemetryReading.booth_id, func.max(TelemetryReading.ts).label("ts"))
                .group_by(TelemetryReading.booth_id)
                .subquery()
            )
            rows = session.execute(
                select(TelemetryReading).join(
                    latest, (TelemetryReading.booth_id == latest.c.booth_id) & (TelemetryReading.ts == latest.c.ts)
                )
            ).scalars()
            for r in rows:
                for measure, value in (
                    ("temperature_c", r.temperature_c),
                    ("humidity_pct", r.humidity_pct),
                    ("airflow_m_s", r.airflow_m_s),
                    ("filter_dp_pa", r.filter_dp_pa),
                ):
                    readings.add_metric([r.booth_id, measure], value)
        except Exception:  # noqa: BLE001
            logger.exception("metrics: database query failed")
            return
        finally:
            session.close()
        yield from (investigations, events, tickets, readings)


_plant_collector: PlantCollector | None = None


def register_plant_collector(session_factory: Callable[[], Any]) -> None:
    """Register the database gauges once per process (the registry is global)."""
    global _plant_collector
    if _plant_collector is None:
        _plant_collector = PlantCollector(session_factory)
        REGISTRY.register(_plant_collector)
