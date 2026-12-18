// Shapes of the PaintOps API responses (see docs/learn/02-async-streaming-api.md).

export type StepKind =
  | "run_started"
  | "node"
  | "tool_call"
  | "tool_result"
  | "interrupt"
  | "run_finished"
  | "run_failed"

export type Step = {
  investigation_id: string
  seq: number
  node: string
  /** "" for the top-level graph, "<name>_agent:<task id>" inside a specialist. */
  namespace: string
  kind: StepKind
  payload: Record<string, unknown>
  ts: string | null
}

export type InvestigationStatus =
  | "processing"
  | "awaiting_approval"
  | "approved"
  | "rejected"
  | "monitored"
  | "invalid"
  | "failed"
  | (string & {})

export type InvestigationSummary = {
  investigation_id: string
  event_id: string
  status: InvestigationStatus
  severity: string | null
  recurrence_count: number | null
  booth_id: string | null
  defect_type: string | null
  created_at: string | null
}

export type ToolCallRecord = { name: string; args: Record<string, unknown>; result?: unknown }

export type Finding = {
  specialist: string
  status: "ok" | "failed" | (string & {})
  hypothesis: string
  confidence: number
  evidence: string[]
  sop_references?: { doc_id: string; title: string; chunk_id?: string }[]
  tool_calls?: ToolCallRecord[]
  error?: string
}

export type TicketDraft = {
  ticket_type: string
  priority: string
  title: string
  description: string
  sop_references?: string[]
}

export type InvestigationDetail = {
  investigation_id: string
  thread_id: string
  trace_id: string
  trace_url: string | null
  status: InvestigationStatus
  recurrence_count: number | null
  severity: string | null
  suspected_cause: string | null
  evidence: string[] | null
  sop_references: { doc_id: string; title: string; chunk_id?: string; score?: number }[] | null
  proposed_action: string | null
  analysis_provider: string | null
  ticket_draft: TicketDraft | null
  findings: Finding[]
  revision_count: number
  reviewer: string | null
  review_comment: string | null
  created_at: string | null
  updated_at: string | null
  event: {
    event_id: string
    timestamp: string
    plant_id: string
    production_line: string
    booth_id: string
    body_id: string
    defect_type: string
    model_confidence: number
    telemetry: Record<string, number> | null
    source: string | null
  } | null
  ticket: {
    ticket_id: string
    title: string
    status: string
    priority: string
    approved_by: string | null
    approved_at: string | null
  } | null
}

export type GraphShape = {
  nodes: { id: string }[]
  edges: { source: string; target: string; conditional: boolean }[]
}

export type GraphStructure = GraphShape & { specialists: Record<string, GraphShape> }

export type Stats = {
  events_total: number
  investigations_total: number
  investigations_by_status: Record<string, number>
  awaiting_approval: number
  investigations_by_defect: Record<string, number>
  tickets_by_status: Record<string, number>
  active_runs: number
}

export type ObservabilityRow = {
  investigation_id: string
  status: InvestigationStatus | "unknown"
  booth_id: string | null
  defect_type: string | null
  trace_id: string
  trace_url: string | null
  runs: number
  duration_s: number
  model_calls: number
  tokens: number
  last_run_at: string | null
}

export type Observability = {
  tracing: boolean
  links: { langfuse: string | null; grafana: string }
  runs_measured: number
  runs_in_progress: number
  latency: { start_runs: number; p50_s: number | null; p95_s: number | null; mean_s: number | null }
  model: { name: string; calls: number; prompt_tokens: number; completion_tokens: number }
  cost: { per_1k_tokens: number; estimated: number }
  investigations: ObservabilityRow[]
}

export type Booth = {
  booth_id: string
  plant_id: string
  production_line: string
  booth_type: string
  events_total: number
  last_event_at: string | null
  awaiting_approval: number
  latest_telemetry: {
    ts: string
    temperature_c: number
    humidity_pct: number
    airflow_m_s: number
    filter_dp_pa: number
  } | null
}

export type Ticket = {
  ticket_id: string
  investigation_id: string
  event_id: string
  ticket_type: string
  priority: string
  title: string
  description: string
  sop_references: { doc_id: string; title?: string; chunk_id?: string }[]
  status: string
  approved_by: string | null
  approved_at: string | null
  created_at: string | null
}

export type EventAccepted = {
  event_id: string
  investigation_id: string
  thread_id: string
  status: string
  message: string
  stream_url: string
}

export type Decision = "approved" | "rejected" | "revise"

export type DecisionResponse = {
  investigation_id: string
  status: string
  ticket_id: string | null
  message: string
}

/** One compact item of the plant-wide feed (GET /api/events/stream). */
export type FeedItem = {
  investigation_id: string
  seq: number
  node: string
  kind: StepKind
  ts: string | null
  status?: string
}
