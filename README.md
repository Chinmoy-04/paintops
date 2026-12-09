# PaintOps — Agentic Quality Deviation Investigation

An agentic quality-investigation workflow that turns **synthetic** automotive paint-inspection events into evidence-backed, human-approved maintenance or quality actions using **LangGraph**, **n8n**, **RAG**, and **SQL**.

> **SYNTHETIC decision-support demo only.** Events, SOPs, thresholds, and tickets are fictional portfolio examples. PaintOps does not connect to PLCs, robots, or production lines and never creates tickets without human approval.

![PaintOps demo storyboard](docs/demo.gif)

## Problem and use case

A synthetic paint shop receives CV inspection events. Isolated defects may be noise; repeated same-booth defects can warrant investigation. PaintOps correlates history, retrieves synthetic SOPs, drafts an action proposal, and pauses for human approval.

## Architecture

```mermaid
flowchart TD
    A["Synthetic inspection event"] --> B["n8n Webhook"]
    B --> C["Normalise payload"]
    C --> D["FastAPI POST /api/events"]
    D --> E["LangGraph workflow"]
    E --> F["Validate / deduplicate"]
    F --> G["SQL recent booth defects"]
    G --> H["RAG paint SOPs"]
    H --> I["Analyse evidence"]
    I --> J{"Deterministic route"}
    J -->|Monitor| K["Record observation"]
    J -->|Action required| L["Draft ticket"]
    L --> M["Human interrupt"]
    M -->|Approved| N["Create SQL ticket"]
    M -->|Rejected| O["Record rejection"]
```

Source diagram: [`docs/architecture.mmd`](docs/architecture.mmd).

**Business SQLite** (`data/paintops.db`) stores events, investigations, tickets, and audit rows. **Checkpoint SQLite** (`data/checkpoints/langgraph.db`) stores LangGraph thread state only.

## LangGraph workflow

Nodes: `validate_event` → `fetch_line_context` → `retrieve_sop` → `analyse_deviation` → `route_decision` → (`record_observation` | `draft_ticket` → `human_review` → `create_ticket` | `record_rejection`).

Routing is **deterministic Python** (`RECURRENCE_ACTION_THRESHOLD`, high/critical severity). The LLM (or `DEMO_MODE` rules) may summarise evidence but cannot bypass human approval.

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
- `investigations` — one per event; statuses include `monitored`, `awaiting_approval`, `approved`, `rejected`
- `action_tickets` — unique on `investigation_id`; created **only** after approval
- `audit_events` — workflow/API audit trail

## n8n workflows

`docker compose up` starts n8n (http://localhost:5678) with five workflows from
[`n8n/workflows/`](n8n/workflows/), imported by [`n8n/start.sh`](n8n/start.sh) at every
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

## Evaluation

```bash
.\.venv\Scripts\python.exe evaluation\evaluate.py
```

Metrics are **measured** from `evaluation/test_cases.json` (synthetic labels). See `evaluation/last_results.json` after a run. Limitations: synthetic set, defect category comes from the fixture (no vision model), scores do not imply production readiness.

## Run locally

### Prerequisites

- Python 3.11 or 3.12
- Docker / Docker Compose (optional, for full stack + n8n)

### Quick start (venv)

```bash
cp .env.example .env
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe scripts\seed_db.py
.\.venv\Scripts\python.exe scripts\build_sop_index.py
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
```

In another terminal, start the React control room (Node.js 20 or newer):

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173. The UI calls the API at `VITE_API_BASE` (default
`http://localhost:8000`); copy `web/.env.example` to `web/.env` to change it.

### Docker Compose

Needs Docker Desktop (or Docker Engine with Compose v2). From a clean clone:

```bash
docker compose up --build
```

| Service | What it is | Address |
|---|---|---|
| `web` | React control room, built and served by nginx | http://localhost:8080 |
| `api` | FastAPI + LangGraph | http://localhost:8000/docs |
| `postgres` | Business data **and** LangGraph checkpoints | inside the network only |
| `init` | One-shot: creates tables, seeds the synthetic plant, builds the SOP index | exits when done |
| `n8n` | Ingestion, notifications, escalation, simulator and error workflows, imported from `n8n/` at start | http://localhost:5678 |
| `mailpit` | Catches email sent inside the stack | http://localhost:8025 |
| `vllm` | Model server on an NVIDIA GPU, only with `--profile gpu`; the agents use it when `DEMO_MODE=false` | http://localhost:8001 |

`docker compose down` keeps the data; `docker compose down -v` deletes it. Passwords and
the API key have development defaults; set your own in `.env` (see `.env.example`).

Development with live code sync (API restarts on edits under `app/`; Vite dev server on
http://localhost:5173 hot-reloads `web/src/`):

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml watch
```

`DEMO_MODE=true` runs deterministic analysis (`analysis_provider: demo_rules`) without paid LLM keys. The real graph, SQL, RAG, routing, checkpointing, and approval flow still execute.

`DEMO_MODE=false` runs the specialists on a real model through any OpenAI-compatible server at `LLM_BASE_URL`: `docker compose --profile gpu up -d vllm` (Qwen2.5-3B-Instruct AWQ on an NVIDIA GPU), then `DEMO_MODE=false docker compose --profile gpu up -d api`. Without a GPU, point `LLM_BASE_URL` at Ollama's `/v1` and set `LLM_MODEL`. The model picks the tool calls and writes each finding as JSON, which is validated with one repair attempt; severity and routing stay deterministic.

### Example requests

Direct FastAPI:

```bash
curl -X POST http://localhost:8000/api/events ^
  -H "Content-Type: application/json" ^
  -H "X-PaintOps-Key: paintops-dev-key" ^
  -d "{\"event_id\":\"QC-DEMO-1\",\"timestamp\":\"2026-10-30T09:15:00Z\",\"plant_id\":\"PLANT-01\",\"production_line\":\"PAINT-LINE-01\",\"booth_id\":\"BOOTH-03\",\"body_id\":\"CAR-008721\",\"defect_type\":\"orange_peel\",\"model_confidence\":0.94,\"telemetry\":{\"booth_temperature_c\":24.5,\"humidity_pct\":72.0,\"airflow_m_s\":1.8},\"source\":\"synthetic_cv_inspection\"}"
```

n8n webhook (the same key, checked by n8n and then sent on to the API):

```bash
curl -X POST http://localhost:5678/webhook/paintops-event ^
  -H "Content-Type: application/json" ^
  -H "X-PaintOps-Key: paintops-dev-key" ^
  -d "{\"event_id\":\"QC-N8N-1\",\"timestamp\":\"2026-10-30T09:15:00Z\",\"plant_id\":\"PLANT-01\",\"production_line\":\"PAINT-LINE-01\",\"booth_id\":\"BOOTH-03\",\"body_id\":\"CAR-008721\",\"defect_type\":\"orange_peel\",\"model_confidence\":0.94,\"telemetry\":{\"booth_temperature_c\":24.5,\"humidity_pct\":72.0,\"airflow_m_s\":1.8}}"
```

### Tests and helpers

```bash
.\.venv\Scripts\python.exe -m pytest
.\.venv\Scripts\python.exe evaluation\evaluate.py
.\.venv\Scripts\python.exe scripts\seed_db.py
.\.venv\Scripts\python.exe scripts\build_sop_index.py
.\.venv\Scripts\python.exe scripts\make_demo_gif.py
```

Reset local demo DBs (destructive):

```bash
.\.venv\Scripts\python.exe scripts\reset_demo.py
```

## Limitations and safety

- All data and procedures are synthetic training examples.
- No PLC / OPC-UA / MQTT / ERP integration.
- No automatic production stop, parameter change, vehicle release, or rework authorisation.
- Every action ticket requires human approval; rejections create no tickets.
- Single-process `SqliteSaver` checkpointer — not horizontally scalable.

## Possible production evolution

- PostgreSQL for business data and durable checkpoints
- Authentication / RBAC for reviewers
- Observability (structured tracing, metrics)
- Real MES/QMS integration only after validation
- Azure Container Apps / AWS ECS + managed Postgres (see plan cloud notes)

## Spec

Build plan: [`docs/MASTER_PLAN.md`](docs/MASTER_PLAN.md); progress: [`docs/PROGRESS.md`](docs/PROGRESS.md).
