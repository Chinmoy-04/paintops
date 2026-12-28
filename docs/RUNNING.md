# Running PaintOps

## Prerequisites

- Python 3.11 or 3.12
- Docker / Docker Compose (optional, for full stack + n8n)

## Quick start (venv)

```bash
cp .env.example .env
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe -m pip install -r agents\equipment_maf\requirements.txt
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

## Docker Compose

Needs Docker Desktop (or Docker Engine with Compose v2). From a clean clone:

```bash
docker compose up --build
```

| Service | What it is | Address |
|---|---|---|
| `web` | React control room, built and served by nginx | http://localhost:8080 |
| `api` | FastAPI + LangGraph | http://localhost:8000/docs |
| `equipment-agent` | The equipment specialist on Microsoft Agent Framework, over A2A; reads plant data only through the API | inside the network only |
| `vision` | The defect classifier (FastAPI + ONNX Runtime, CPU) with Grad-CAM heatmaps | http://localhost:8002/docs |
| `postgres` | Business data **and** LangGraph checkpoints | inside the network only |
| `init` | One-shot: creates tables, seeds the synthetic plant and the knowledge graph, builds the SOP index and caches the embedding and reranker models | exits when done |
| `n8n` | Ingestion, notifications, escalation, simulator and error workflows, imported from `n8n/` at start | http://localhost:5678 |
| `mailpit` | Catches email sent inside the stack | http://localhost:8025 |
| `vllm` | Model server on an NVIDIA GPU, only with `--profile gpu`; the agents use it when `DEMO_MODE=false`. Also serves the fine-tuned adapter as `paintops-ft` when one has been trained | http://localhost:8001 |
| `finetune` | One-shot QLoRA training on the GPU, only with `--profile finetune` (stop `vllm` first) | — |
| `langfuse-web`, `langfuse-worker` | Langfuse: traces of every investigation (UI and ingestion; background writer). Its tables live in the `langfuse` schema of the same Postgres | http://localhost:3000 |
| `clickhouse`, `langfuse-redis`, `langfuse-minio` | Langfuse's trace store, queue and raw-event storage | inside the network only |
| `prometheus` | Scrapes the API's `/metrics` every 15 s, keeps 7 days and the exemplars | http://localhost:9190 |
| `grafana` | The agent health and plant quality dashboards; view without logging in | http://localhost:3001 |

`docker compose down` keeps the data; `docker compose down -v` deletes it. Passwords and
the API key have development defaults; set your own in `.env` (see `.env.example`).

Development with live code sync (API restarts on edits under `app/`; Vite dev server on
http://localhost:5173 hot-reloads `web/src/`):

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml watch
```

## One whole shift

With the stack up on fresh data, this plays a shift and checks every step: defects and images arrive, the agents investigate, a reviewer rejects, revises, approves and labels, the n8n line simulator runs, and every email, trace and metric is accounted for. It takes 3 to 5 minutes and deletes nothing.

```bash
.\.venv\Scripts\python.exe scripts\run_shift.py
```

## Settings that change how it runs

`DEMO_MODE=true` (the default) runs the specialists on a scripted model (`provider: demo_scripted`): no GPU and no keys. The real graph, tools, SQL, RAG, routing, checkpointing, and approval flow still execute.

`EQUIPMENT_MODE=local docker compose up -d api` runs the equipment specialist inside the API again instead of on `equipment-agent`.

`DEMO_MODE=false` runs the specialists (the remote equipment agent too) on a real model through any OpenAI-compatible server at `LLM_BASE_URL`: `docker compose --profile gpu up -d vllm` (Qwen2.5-3B-Instruct AWQ on an NVIDIA GPU), then `DEMO_MODE=false docker compose --profile gpu up -d api`. Without a GPU, point `LLM_BASE_URL` at Ollama's `/v1` and set `LLM_MODEL`. The model picks the tool calls and writes each finding as JSON, which is validated with one repair attempt; severity and routing stay deterministic.

## Kubernetes (kind)

The same stack runs on a local [kind](https://kind.sigs.k8s.io/) cluster, as plain manifests (`deploy/k8s/`) or as a Helm chart (`deploy/helm/paintops/`), behind a Traefik Ingress at `http://paintops.localhost:8090`. There the API only queues runs in a Postgres table (`RUN_EXECUTOR=queue`), and a separate worker Deployment (`python -m app.worker`) runs them, so the API (autoscaled on CPU) and the workers scale separately. vLLM stays on the host GPU. Steps and exercises (autoscaling, rolling update, rollback, worker drain): [`deploy/README.md`](../deploy/README.md).

## Public demo and CI/CD

Every pull request runs the lint, the tests (SQLite and Postgres), the web build, a demo-mode evaluation gate, Helm lint, and builds and scans the four images for x86 and Arm. Merges to `main` and `v*` tags publish them to GitHub Container Registry ([`ci.yml`](../.github/workflows/ci.yml)).

The public demo is designed for free hosting: the UI on Vercel, and the rest on one Oracle Always Free VM with k3s and the same Helm chart. It uses the scripted model, is read-only (`PUBLIC_READ_ONLY=true`: the API refuses writes without the key), is rate limited per visitor, and a job resets it every 6 hours. Setup and secrets checklist: [`deploy/oracle/README.md`](../deploy/oracle/README.md).

While Oracle has no free capacity, the demo runs on Vercel, Render and Neon instead ([`render.yaml`](../render.yaml)). The API there has 512 MB, so its search models run on ONNX Runtime instead of PyTorch (`ONNX_DIR`), and a daily GitHub Actions job runs the full stack to fill the database. Steps: [`deploy/render/README.md`](../deploy/render/README.md).

## Example requests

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

## Tests and helpers

```bash
.\.venv\Scripts\python.exe -m pytest
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\python.exe evaluation\evaluate.py --gate   # what CI requires
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode demo
# The same with the equipment specialist over A2A (agent and data endpoints start in-process):
$env:EQUIPMENT_MODE="a2a"; .\.venv\Scripts\python.exe evaluation\evaluate.py --mode demo
.\.venv\Scripts\python.exe scripts\seed_db.py
.\.venv\Scripts\python.exe scripts\build_sop_index.py
```

Reset local demo DBs (destructive):

```bash
.\.venv\Scripts\python.exe scripts\reset_demo.py
```
