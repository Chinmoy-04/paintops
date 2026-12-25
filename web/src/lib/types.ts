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
  /** Which model wrote it ("demo_scripted", a model name, or "a2a:<model>"). */
  provider?: string
  /** Phase 10: set when the critic lowered the confidence. */
  critic_note?: string | null
  confidence_before_critic?: number | null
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
  /** Phase 10 time travel. */
  fork_of: string | null
  forked_from_checkpoint: string | null
  fork_edits: ForkEdits | null
  forks: ForkSummary[]
  reviewer: string | null
  review_comment: string | null
  /** Phase 11: the event's panel image and what the vision model saw (null without one). */
  image: ImageInfo | null
  created_at: string | null
  updated_at: string | null
  event: {
    event_id: string
    timestamp: string
    plant_id: string
    production_line: string
    booth_id: string
    body_id: string
    /** Null (or "unclassified") while a photo waits for its label. */
    defect_type: string | null
    model_confidence: number | null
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
  /** Phase 11: images waiting in the human labelling queue. */
  awaiting_label: number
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
  links: { langfuse: string | null; grafana: string | null }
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

/** One ranked passage at any stage of GET /api/rag/search (Phase 9). */
export type RagRow = {
  doc_id: string
  title: string
  doc_type: "procedure" | "troubleshooting" | "incident" | (string & {})
  chunk_id: string
  score: number | null
  /** The chunk, or its whole section when parent expansion is on (results only). */
  text: string
  parent_id?: string
  quote?: string
}

export type CitationFlag = { doc_id: string | null; reason: string; removed: boolean }

export type RagSearch = {
  query: string
  searched_query: string
  config: Record<"vector" | "bm25" | "rewrite" | "filters" | "rerank" | "parent", boolean>
  filters: { defect: string | null; booth_type: string | null }
  candidates_after_filters: number
  bm25?: RagRow[]
  vector?: RagRow[]
  vector_error?: string
  fused: RagRow[]
  reranked?: RagRow[]
  rerank_error?: string
  results: RagRow[]
  defect: string | null
  booth_id: string | null
  booth_type: string | null
  citation_check: { kept: string[]; flags: CitationFlag[] }
  investigation: {
    investigation_id: string
    event_id: string
    defect: string
    booth_id: string
    agent_query: string | null
    cited: { doc_id: string; title?: string; via?: string }[]
  } | null
}

export type KgEntity = { id: string; kind: string; label: string } & Record<string, unknown>

export type KgRelated = {
  doc_id: string
  title: string
  doc_type: string
  hops: number
  path: string[]
  matches_defect: boolean
  quote?: string
}

export type KgEntityDetail = {
  entity: KgEntity
  related_documents: KgRelated[]
  entities: KgEntity[]
  edges: { source: string; relation: string; target: string }[]
}

// --- Phase 10: memory, supervisor, critic, time travel -------------------------------

export type SimilarCase = {
  investigation_id: string
  score: number
  booth_id: string
  defect_type: string
  outcome: "approved" | "rejected" | "monitored" | (string & {})
  severity: string | null
  suspected_cause: string | null
  review_comment: string | null
  revision_notes: string[]
  ticket_id: string | null
}

export type KnownIssue = {
  booth_id: string
  defect_type: string
  approved: number
  rejected: number
  monitored: number
  last_outcome: string
  last_cause: string | null
  last_ticket_id: string | null
  cases: string[]
  text: string
  updated_at: string
}

export type CriticIssue = { specialist: string; kind: "missing_check" | "unsupported_claim" | "model_note" | (string & {}); detail: string }

export type AgentState = {
  memories: { similar_cases: SimilarCase[]; known_issues: KnownIssue[] } | null
  plan: {
    base: string[]
    added: string[]
    second_round: string[]
    reasons: string[]
    source: string
    error: string | null
  } | null
  specialists_planned: string[] | null
  critique: {
    pass: number
    issues: CriticIssue[]
    send_back: Record<string, string[]>
    lowered: Record<string, number>
    model_error: string | null
    severity_before: string | null
    severity_after: string | null
  } | null
  critique_round: number | null
  reviewed_findings: Finding[] | null
  route: string | null
  severity: string | null
  event: InvestigationDetail["event"]
  recurrence_count: number | null
  fork_of: string | null
  /** Phase 12: the model this run used (not set in demo mode). */
  llm_model?: string | null
  next: string[]
}

export type Checkpoint = {
  checkpoint_id: string
  parent_checkpoint_id: string | null
  step: number | null
  source: string | null
  next: string[]
  created_at: string
  summary: {
    severity: string | null
    route: string | null
    recurrence_count: number | null
    specialists_planned: string[] | null
    findings: number
    critique_round: number | null
    model_confidence: number | null
    telemetry: Record<string, number> | null
  }
}

export type ForkEdits = {
  event?: { defect_type?: string; model_confidence?: number; telemetry?: Record<string, number> }
  recurrence_count?: number
  specialists_planned?: string[]
}

export type ForkSummary = {
  investigation_id: string
  status: InvestigationStatus
  severity: string | null
  checkpoint_id: string | null
  edits: ForkEdits | null
  created_at: string | null
}

export type ForkResult = { investigation_id: string; fork_of: string; checkpoint_id: string; as_node: string; next: string[]; model?: string | null }

/** Phase 12: the model new runs use and the models the server offers (base + adapters). */
export type ModelInfo = { demo_mode: boolean; default: string; available: string[]; reachable: boolean }

export type TicketDraftEdit = { title?: string; description?: string; priority?: string; ticket_type?: string }

/** Phase 11: an event image (app/services/vision.py image_summary). */
export type ImageStatus = "pending" | "classified" | "needs_label" | "labelled"

export type ImageInfo = {
  image_id: string
  event_id: string
  investigation_id: string | null
  status: ImageStatus
  predicted_type: string | null
  confidence: number | null
  probabilities: Record<string, number> | null
  model_version: string | null
  error: string | null
  label: string | null
  labelled_by: string | null
  labelled_at: string | null
  created_at: string | null
  image_url: string
  heatmap_url: string | null
  /** Gallery only. */
  booth_id?: string | null
  investigation_status?: InvestigationStatus | null
}

export type ImageEventCreate = {
  event_id: string
  timestamp: string
  plant_id: string
  production_line: string
  booth_id: string
  body_id: string
  image: string
  source: string
}
