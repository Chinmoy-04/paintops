# How PaintOps works

The details behind the [README](../README.md). Diagrams of the same system: [`docs/ARCHITECTURE.md`](ARCHITECTURE.md). Models and
their measurements: [`docs/MODELS.md`](MODELS.md). Installing and running: [`docs/RUNNING.md`](RUNNING.md).

**Postgres** (with pgvector) holds the business data, the LangGraph checkpoints and the long-term memory Store (SQLite files are used when you run the API from a venv without Postgres). A run is an asyncio task inside the API; every step is stored in `investigation_steps` and streamed to the UI over SSE.

## LangGraph workflow

`intake` → `classify_defect` (images only; unsure → `label_image`, no defect → `record_no_defect`) → `triage` → `recall_memory` → `plan_investigation` → specialists in parallel → `synthesise` → `critique` (may send specialists back once) → `route_decision` → (`record_observation` | `draft_ticket` → `human_review` → `create_ticket` | `record_rejection` | back to `draft_ticket` on *revise*, at most twice) → `notify`.

- **Specialists** (`app/graph/specialists/`) are subgraphs with their own agent → tools loop. Which ones run is a fixed map per defect type. *Environment* compares the booth's last hour of telemetry with its own baseline; *equipment* reads maintenance history and the booth's defect mix; *process* searches the SOP library, checks the active material batch, and looks the booth up in the knowledge graph for linked past incidents. Each returns a `Finding` (hypothesis, confidence, evidence, tool calls); a failed specialist returns an honest `failed` finding instead of sinking the run.
- **The equipment specialist can run elsewhere** (Phase 7A): `agents/equipment_maf/` is the same specialist built on Microsoft Agent Framework and served over the A2A protocol. With `EQUIPMENT_MODE=a2a` (the Compose default) the graph sends the event to it, gets back its tool log (which tools, which arguments, what PaintOps' read-only API returned), validates it, and writes the finding itself with the same rules as the local specialist. The remote agent's own words never become the finding. If it is down, slow (30 s limit) or answers nonsense, the finding is `failed` and the run goes on. `EQUIPMENT_MODE=local` puts it back in the API process; demo results are identical either way.
- **The model** chooses the tool calls and writes each finding as JSON, validated with one repair attempt. In `DEMO_MODE` a scripted model plays back fixed tool calls and deterministic rules write the finding.
- **Routing is deterministic Python** (`app/graph/routing.py`): action required when the same defect recurs at least `RECURRENCE_ACTION_THRESHOLD` times in the window, or severity is high/critical. Severity comes from the camera's confidence and recurrence; a finding can raise it from low to medium, never higher, so the model cannot push an event into a ticket.
- **A person approves every ticket**: `human_review` is a LangGraph `interrupt()`; the run is checkpointed and resumes when the reviewer decides. The reviewer can edit the draft (title, description, priority) and approve it as edited.
- **Long-term memory** (Phase 10, `app/memory/`): a LangGraph Store (`AsyncPostgresStore` with pgvector) keeps one item per finished investigation (outcome, reviewer comment, revision notes) and per-booth known issues. `recall_memory` finds similar past cases by meaning and passes them to the specialists; the new *history* specialist searches them with a tool and counts the defect across booths of the line and shifts.
- **Dynamic supervisor and critic**: `plan_investigation` keeps the fixed map and may add specialists or a second round (rules, plus the model with a real LLM), never remove one. `critique` sends failed or tool-skipping specialists back once, and lowers the confidence of claims the tool results do not support; it never raises severity.
- **Time travel**: `POST /api/investigations/{id}/fork` starts a what-if run from any checkpoint with edited state (event fields, recurrence, planned specialists). A fork is its own investigation, cannot be approved, writes no memory, and the UI compares it with the original side by side.

## Retrieval and the knowledge graph

`app/rag/` holds the retrieval pipeline behind `search_sops` (Phase 9). The library in `data/sops/` has 41 synthetic documents: 25 procedures (SOP), 8 troubleshooting guides (TSG) and 8 past incident reports (INC), each with front matter naming the defects and booth types it covers.

- **Query rewriting** from the event: the defect's words and telemetry hints (high humidity, low airflow, cold booth) go in front of the agent's own query, which with the real model is often generic.
- **Metadata filters**: only documents that address the event's defect and fit the booth's coat.
- **Hybrid search**: BM25 (`bm25.py`, written out by hand: it catches ids like `BOOTH-07` that embeddings miss) and vectors (LlamaIndex + Chroma), combined by reciprocal rank fusion.
- **Reranking** of the top 12 chunks with a cross-encoder (`cross-encoder/ms-marco-MiniLM-L6-v2`).
- **One result per document**, and each 200-character match expanded to its whole section (parent-document expansion).
- **Citation check** (`citations.py`): `synthesise` keeps a cited document only if it exists, contains the quoted passage and addresses the defect; removals and ids a finding names that do not exist are flagged on the analysis and listed in the evidence.
- **Knowledge graph** (`graph.py`, tables `kg_entities` / `kg_relations`, rebuilt at every seed): booths, lines, equipment, batches, materials, defects and documents, joined by `on_line`, `has`, `used_in`, `of_material`, `addressed_by`, `involved` and `showed`. The process agent's `graph_lookup` tool walks up to 3 hops to the documents linked to an entity (BOOTH-05 → its batch → material BC-SILVER-455 → a craters incident on another booth with the same material) and retrieves each one's passage for the event's defect. Past incidents are evidence and citations; they do not change a finding's confidence.

Both models are loaded once per process and cached by `init`; the API runs with `HF_HUB_OFFLINE=1`. Every stage can be switched off (`RetrievalConfig`), which is how the evaluation measures each technique and how the UI's retrieval inspector shows them. API: `GET /api/rag/search`, `GET /api/kg/entities`, `GET /api/kg/entities/{id}`.

## The site

`web/` (Vite, React, TypeScript, Tailwind, shadcn/ui, React Three Fiber). One 3D paint shop runs behind every page.

| Page | What it is for |
|---|---|
| Home and Demo | The story in nine chapters; the last one starts any of five test cases, live or as a recorded run |
| Control room | The nine booths with their live state, readings against normal, the newest cases, photo upload, and a way into each booth |
| Investigation | One case from report to result: evidence, your decision, the outcome. *Look inside the run* has every step, tool call and raw value, the agents' memory and plan, and what-if copies |
| Review inbox, Tickets | What waits for a person, most serious first; what approvals created, and why |
| Workflows | The agent graph as the API describes it; choose an ending and its way lights up |
| Retrieval | One search, stage by stage, with a switch for each technique |
| Knowledge graph | "Has this happened before?", drawn through the plant, or as a list |
| Observability, Compare | Run times and model use; two runs side by side |

Nothing needs the 3D: with reduced motion, without WebGL or on a weak device the same pages work with still pictures.

## Example event

```json
{
  "event_id": "QC-2026-00421",
  "timestamp": "2026-10-30T09:15:00Z",
  "plant_id": "PLANT-01",
  "production_line": "PAINT-LINE-01",
  "booth_id": "BOOTH-03",
  "body_id": "CAR-008721",
  "defect_type": "orange_peel",
  "model_confidence": 0.94,
  "telemetry": {
    "booth_temperature_c": 24.5,
    "humidity_pct": 72.0,
    "airflow_m_s": 1.8
  },
  "source": "synthetic_cv_inspection"
}
```

## Data model

- `inspection_events` — one row per `event_id`
- `investigations` — one per event; statuses `processing`, `monitored`, `awaiting_approval`, `approved`, `rejected`, `invalid`, `failed`; findings, evidence and the ticket draft are stored on it
- `investigation_steps` — every streamed graph step, for replay
- `action_tickets` — unique on `investigation_id`; created **only** after approval
- `audit_events` — workflow/API audit trail
- `notification_outbox` — emails waiting for n8n (approval needed, escalation, ticket created, rejected)
- `booths`, `telemetry_readings`, `maintenance_logs`, `material_batches` — the synthetic plant the agents' tools read (`app/database/seed.py`: 1 plant, 3 lines, 9 booths, 48 h of data with three planted problems)

## n8n workflows

`docker compose up` starts n8n (http://localhost:5678) with five workflows from
[`n8n/workflows/`](../n8n/workflows/), imported by [`n8n/start.sh`](../n8n/start.sh) at every
start, with the API key stored as an n8n credential:

| Workflow | Trigger | What it does |
|---|---|---|
| Event ingestion | `POST /webhook/paintops-event`, needs `X-PaintOps-Key` | Checks the required fields (400 if any are missing), posts to `/api/events`, returns the API's answer (503 if the API is down) |
| Notifications to Mailpit | every 30 s | Emails each pending row of `notification_outbox` (approval needed, escalation, ticket created, rejected), then marks it sent, or failed after 3 tries |
| Approval escalation | every 5 min | Queues an escalation for investigations awaiting approval for more than 30 min |
| Line simulator | every 2 min, **off by default** | Starts a random demo scenario; turn it on in the editor |
| Workflow errors | any of the above failing | Emails the n8n admin with the failed node and error |

All email lands in Mailpit (http://localhost:8025); nothing leaves your machine. The
files in `n8n/` are the source of truth: an edit made only in the n8n editor is replaced
at the next start, so export it back into `n8n/workflows/` to keep it.

## Observability

One investigation id joins everything. Its Langfuse trace id is the same UUID without dashes, so you can follow one investigation from the UI to its trace, its metrics and its log lines without a lookup table.

| Where | What you see |
|---|---|
| **Langfuse** (http://localhost:3000, self-hosted) | One trace per investigation: a span per node, specialist subgraph node, tool call and model call (with tokens and latency). A resume after a review decision joins the same trace. The remote equipment agent's own Microsoft Agent Framework spans (`invoke_agent`, each tool) arrive over OTLP with the W3C `traceparent` header and sit inside the PaintOps equipment span. |
| **Prometheus** `/metrics` (scraped at http://localhost:9190) | Runs by mode and status, run and node latency, tool calls by outcome, model calls and tokens, approval wait, runs in progress; investigations, inspection events, tickets and the latest booth readings, read from the database at each scrape. Latency samples carry the trace id as an exemplar. |
| **Grafana** (http://localhost:3001) | Two provisioned dashboards: *agent health* and *plant quality*. A dot on a latency panel is one run: its exemplar opens that trace in Langfuse. |
| **Logs** | One JSON object per line; every line written during a run carries `investigation_id` and `trace_id`: `docker compose logs api \| grep <investigation id>`. |
| **UI** (Observability page) | Run-time p50/p95, model calls, tokens and an estimated cost (`LLM_COST_PER_1K_TOKENS`, 0 for the local model), and each recent investigation with its trace link. The investigation screen links to its trace too. |

Tracing is off unless `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are set; Docker Compose sets them, and Langfuse creates that project, its keys and a user (`admin@paintops.local` / `paintops-dev`) at first start.

## Limitations and safety

- All data and procedures are synthetic training examples.
- No PLC / OPC-UA / MQTT / ERP integration.
- No automatic production stop, parameter change, vehicle release, or rework authorisation.
- Every action ticket requires human approval; rejections create no tickets.
- No login or roles: anyone who can open the UI can review and start demo scenarios, unless `PUBLIC_READ_ONLY=true`.
- In Compose, runs are asyncio tasks inside one API process: a run in progress when the API stops stays `processing`. On Kubernetes a stopping worker hands its runs back to the queue; a worker killed outright (OOM, node lost) leaves its job `running` (see `docs/PROGRESS.md`).
- The vision model is trained and tested on synthetic images only; real panel photos would need real labelled data.
- With the real 3B model, findings can state facts no tool returned and the base model sometimes skips its tools; the evaluation measures both (see [`evaluation/RESULTS.md`](../evaluation/RESULTS.md)). The fine-tuned model calls its tools every time and finds slightly more of the planted signals, but it sometimes writes a count no tool returned. Severity and routing do not depend on the model's text.
