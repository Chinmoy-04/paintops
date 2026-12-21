# PaintOps — Agentic Quality Deviation Investigation

An agentic quality-investigation workflow that turns **synthetic** automotive paint-inspection events into evidence-backed, human-approved maintenance or quality actions. Three specialist agents (**LangGraph**) investigate each defect in parallel with SQL and **RAG** tools, on a local model served by **vLLM** or a scripted demo model; a deterministic policy routes the result; a person approves every ticket in a **React** control room with a live agent graph and a 2D/3D plant floor; **n8n** handles ingestion and email. Everything runs in **Docker Compose** on Postgres.

**v2.0 milestone.** Demo walkthrough: [`docs/DEMO.md`](docs/DEMO.md). Evaluation results: [`evaluation/RESULTS.md`](evaluation/RESULTS.md).

> **SYNTHETIC decision-support demo only.** Events, SOPs, thresholds, and tickets are fictional portfolio examples. PaintOps does not connect to PLCs, robots, or production lines and never creates tickets without human approval.

![PaintOps demo storyboard](docs/demo.gif)

## Problem and use case

A synthetic paint shop receives CV inspection events. Isolated defects may be noise; repeated same-booth defects can warrant investigation. PaintOps correlates history, retrieves synthetic SOPs, drafts an action proposal, and pauses for human approval.

## Architecture

```mermaid
flowchart TD
    EV["Synthetic inspection event"] --> WH["n8n: Event ingestion webhook"]
    EV --> API["FastAPI: POST /api/events (202)"]
    WH --> API
    API --> IN["intake: validate"]
    IN --> CD["classify_defect: vision model (if the event has an image)"]
    CD -.->|"HTTP"| VS["vision container: ONNX Runtime, Grad-CAM"]
    CD -->|"invalid"| RI["record_invalid"]
    CD -->|"unsure"| LI["label_image: interrupt (labelling queue)"]
    CD -->|"no defect"| ND["record_no_defect"]
    LI --> TR
    CD -->|"valid"| TR["triage: SQL recurrence count"]
    TR --> RM["recall_memory: similar past cases (Store)"]
    RM --> PL["plan_investigation: fixed map, may add"]
    PL -->|"Send, in parallel"| ENV["environment agent"]
    PL -->|"Send"| EQ["equipment agent (local, or over A2A on Microsoft Agent Framework)"]
    PL -->|"Send"| PR["process agent"]
    PL -->|"Send, if added"| HI["history agent"]
    ENV --> SY["synthesise: findings + deterministic severity"]
    EQ --> SY
    PR --> SY
    HI --> SY
    SY --> CR["critique"]
    CR -.->|"send back once"| PL
    CR --> RD{"route_decision: Python policy"}
    RD -->|"monitor"| RO["record_observation"]
    RD -->|"action_required"| DT["draft_ticket"]
    DT --> HR["human_review: interrupt"]
    HR -->|"revise"| DT
    HR -->|"approved"| CT["create_ticket"]
    HR -->|"rejected"| RJ["record_rejection"]
    CT --> NO["notify: notification_outbox + memory"]
    RJ --> NO
    NO -.-> N8N["n8n: emails to Mailpit"]
```

Full diagram (with the UI stream and the model server): [`docs/architecture.mmd`](docs/architecture.mmd).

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

## Vision defect model

Events can carry a panel **image** instead of a `defect_type` (Phase 11). `vision/` holds
the whole pipeline:

- **Data:** `vision/generate.py` draws synthetic painted panels (base colour, lighting,
  highlight band, sensor noise) with one of the six defects or none, each from one seed,
  and writes reproducible train / validation / test splits (600 / 150 / 150 per class).
  The dataset is regenerated, not committed.
- **Model:** `vision/train.py` fine-tunes an ImageNet-pretrained MobileNetV3-Small on the
  GPU, fits a temperature on the validation split (calibration), measures the test split
  once and exports to ONNX (`vision/model/`, 4 MB). Measured on the test split (1,050
  images): **accuracy 0.985**, calibration error (ECE) 0.011 → 0.006 after temperature
  scaling; the full report with the confusion matrix is in
  [`vision/REPORT.md`](vision/REPORT.md).
- **Serving:** the `vision` container (FastAPI + ONNX Runtime on the CPU, no PyTorch)
  answers `POST /classify` with the defect type, its confidence, every class probability
  and a **Grad-CAM heatmap**; `GET /sample` returns a synthetic image (the n8n line
  simulator posts these as image events).
- **In the graph:** `classify_defect` uses the model's answer when its confidence is at
  least `VISION_CONFIDENCE_THRESHOLD` (0.9: above it the model was right 99.3% of the time
  on the test split). Otherwise, or when the vision service is down, the run pauses in
  `label_image` (a LangGraph interrupt): the **human labelling queue**. A person's label
  goes on as confidence 1.0. An image with no defect ends in `record_no_defect`.
- **UI:** the control room uploads an image, shows recent images with optional heatmaps
  and labels unsure ones in place; the investigation's *Image* tab shows the heatmap over
  the image and the class probabilities.

API: `GET /api/images` (`?status=needs_label` is the queue), `GET /api/images/{id}/image`,
`GET /api/images/{id}/heatmap`, `POST /api/investigations/{id}/label`. Retraining needs an
NVIDIA GPU and the CUDA build of PyTorch in its own venv (`vision/requirements-train.txt`);
stop vLLM first (`docker compose stop vllm`): the 8 GB card cannot hold both.

## Fine-tuning the local LLM

Phase 12 fine-tunes the agents' model (Qwen2.5-3B-Instruct) on PaintOps' own traces, with
QLoRA on the same 8 GB GPU, and serves the result next to the base model. `finetune/`:

- **Dataset:** `collect.py` sends synthetic events through the normal API in demo mode
  and approves the ones that pause, as the reviewer "dataset-collector (scripted)".
  `build_dataset.py` reads the stored investigations back through the API and rebuilds,
  for every specialist finding, the conversation the specialist had: the brief (event,
  recurrence, recalled memory), each tool call with its real result, and the finding as
  JSON. The targets are the demo-mode findings, written by the specialists' rules over the
  real tool results, so they never state a fact no tool returned. 1,844 examples from 550
  investigations, split by investigation (1,490 / 174 / 180), nothing near an evaluation
  case. 150 of the events (`--process-events`) land at BOOTH-05 while, or just before, a
  batch runs, because batch anomalies are otherwise rare (process positives 22 → 111).
  Half the briefs (fixed by hash) leave out the recalled memory lines: with all of
  them in, the first adapter learnt to copy the memory instead of reading the tools.
  What is in it and its limits: [`finetune/DATA_CARD.md`](finetune/DATA_CARD.md).
- **Training:** `train.py` in the `finetune` container (PEFT + Transformers +
  bitsandbytes, CUDA 13): the base in 4-bit NF4, LoRA r=16 on every linear layer (0.96% of
  the weights), loss on the assistant's tokens only. In the training split, a specialist
  whose findings name a cause in less than 30% of its examples gets those examples repeated
  (`--min-positive`; environment x3, process x2: 1,649 training examples). 2 epochs took
  2 h 29 min with a peak of 4.0 GB; validation loss 0.957 → 0.0014. `--probe N` checks one
  step of N tokens fits before a long run.
- **Serving:** when `finetune/output/paintops-ft/adapter/` exists, vLLM loads it with
  `--enable-lora` and serves it as the model `paintops-ft` beside the AWQ base, in the
  same GPU memory. The adapter (120 MB) is not in git: rerun `train.py` to make it.
- **Where it is used:** the selected model runs the four specialists; the supervisor and
  the critic always use the base model (`get_chat_model(base=True)`), because the adapter
  was trained on specialist conversations only.
- **Model switch:** the sidebar picks the model for new runs (`GET /api/models`,
  `POST /api/models/default`); each run keeps the model it started with, resume included.
- **A/B:** an investigation's *Time travel* tab re-runs the same event from just before
  the specialists on the other model and opens the side-by-side comparison (model and
  tool calls per specialist included).

The environment specialist also gained a tool, `compare_telemetry`, that returns the
last hour's mean, the baseline mean and the delta per metric. Its rule copies those
numbers, so a model trained on the rule copies them too instead of doing the arithmetic
(the previous adapter got the delta wrong in 8 of 20 held-out environment findings).

Measured on the held-out test split ([`finetune/HELDOUT.md`](finetune/HELDOUT.md)) and
on the Phase 8 suite ([`evaluation/RESULTS.md`](evaluation/RESULTS.md)):

| Held-out test split (180 specialist conversations) | base (AWQ) | fine-tuned |
|---|---|---|
| First turn calls a tool (valid name and JSON arguments) | 30% | 100% |
| Confidence error vs the reference (mean) | 0.37 | 0.06 |
| False alarm (reference < 0.5, model ≥ 0.5) | 100% | 13% |
| Missed signal (reference ≥ 0.5, model < 0.5) | 0% | 0% |
| Every number in the evidence found in the tool results | 95% | 93% |
| Seconds per example | 6.0 | 3.3 |

| Phase 8 suite, 36 valid cases, judged by the base model | base | fine-tuned | previous adapter | first adapter (all memory lines) |
|---|---|---|---|---|
| Every planned tool called | 94% | 100% | 100% | 100% |
| Runs that call no tool | 3 | 0 | 0 | 0 |
| Planted signal found | 93% | 96% | 67% | 0% |
| False alarm before the critic | 100% | 7% | 43% | 1% |
| False alarm after the critic | 1% | 1% | 4% | 0% |
| Severity in band / SOP hit | 100% / 92% | 97% / 100% | 97% / 100% | 94% / 100% |
| Judge groundedness (mean) | 0.64 | 0.84 | 0.56 | 0.84 |
| Findings with no factual claim (left out of the mean) | 0 | 33 | 25 | 43 |
| Seconds per case (mean / max) | 15.3 / 23.4 | 11.2 / 20.5 | 7.4 / 22.5 | 6.0 / 14.2 |

The fine-tuned model now beats the base on the suite: it always calls its tools, finds
more of the planted signals (26 of 27 vs 25), rarely overstates before the critic, and its
findings are better grounded. By specialist, judge groundedness base → fine-tuned:
environment 0.96 → 0.99, equipment 0.63 → 0.85, history 0.53 → 0.75, process 0.48 → 0.76.
Three things to keep in mind:

- 33 of its findings make no factual claim ("no change at BOOTH-07"), as the rules'
  quiet findings do (demo mode: 27). The judge's mean leaves them out, which is also how
  the first adapter scored 0.84 while finding nothing. Here the signals are found too.
- The critic still sends back 36 cases: it runs on the base model, which asks for a second
  round in every case, so the run is only a third faster than the base, not twice.
- On the held-out split the history specialist's numbers are found in its tools in 77%
  of findings (previous adapter 100%): it sometimes writes a count the history tool did
  not return.

Both runs are in Langfuse, tagged `model:<name>`. The base column is a new run: the
compare tool changed the base's environment results too (signal 7 → 8 of 8).

```bash
docker compose stop vllm                                   # the GPU holds one of them
docker compose --profile finetune run --rm finetune python -m finetune.train
docker compose --profile gpu up -d vllm                    # now also serves paintops-ft
.\.venv\Scripts\python.exe -m finetune.heldout
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode llm --judge --model paintops-ft
```

## Control room UI

`web/` (Vite, React, TypeScript, Tailwind, shadcn/ui, React Flow, React Three Fiber):

- **Control room**: a *Shift* view (booth floor in 2D or 3D, the plant feed, KPIs) and a *Demo* view that starts the four named scenarios. In 3D, a booth opens a close-up simulator with gauges fed by its telemetry.
- **Investigation**: the live agent graph (nodes light up as steps stream in, with tool calls per specialist), a replay scrubber, the findings, and approve / revise / reject (with an editable draft). *Agents* shows the recalled memory, the plan (what the supervisor added and why) and the critic's review; *Time travel* forks the run from a checkpoint with edits, or re-runs it on the other model (A/B, Phase 12), and opens a side-by-side comparison. The sidebar switches the model new runs use (base or fine-tuned).
- **Review inbox**, **Tickets**, and **Workflows** (the LangGraph graph as the API describes it).
- **Retrieval**: one SOP search stage by stage (rewritten query, BM25, vectors, fused, reranked, cited with the citation check's verdict), with a switch per technique; each investigation links to its own search.
- **Knowledge graph**: search the entities, draw one's neighbourhood at 1 or 2 hops, click a node to move to it, and see the documents `graph_lookup` links to it with their paths.

3D model credits: [`CREDITS.md`](CREDITS.md).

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

## Evaluation

The evaluation runs the **real graph**, not a copy of its rules. Each of the 40 labelled cases in [`evaluation/test_cases.json`](evaluation/test_cases.json) gets a fresh database with the seeded plant (plus any extra history the case needs), then its event runs through the compiled graph up to its first stop: paused for review, monitored, or rejected as invalid. Nobody approves anything.

```bash
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode demo   # scripted model, no GPU
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode llm    # the model at LLM_BASE_URL (start vLLM first)
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode llm --judge   # plus the LLM judge
```

Each mode writes `evaluation/results/<mode>.json` (summary and every case) and rewrites [`evaluation/RESULTS.md`](evaluation/RESULTS.md) with one column per mode, so the two are reported side by side but never mixed. It measures route accuracy, severity band, the specialist plan, SOP retrieval, whether each specialist called its tools, whether it found the problem planted in the seed data (and did not raise one where none is planted), findings that name an id no tool returned, ticket drafts, and that no ticket exists without approval.

**LLM judge** (`--judge`, [`evaluation/judge.py`](evaluation/judge.py)): code can check that a finding names only ids a tool returned, but not that "the nozzle was cleaned 12 days ago" is what the tool said. The judge model splits each finding into claims and copies, for each, 1 to 3 short pieces of the tool results that support it. Code then checks every claim: each quote must be found in the tool results (all its numbers, and most of its words), the quotes must share a word with the claim, and every number in the claim must be in the tool results or follow from the quoted numbers by a difference, sum, ratio or percent change ("humidity up 20.16%" is 70.32 - 50.16; code does the arithmetic, not the model; the same key's value in another tool result also counts). Conclusions ("no anomaly found") and advice are left out: no tool result states them. The score is the share of claims accepted. Asked for a plain 0-1 score instead, the local 3B model gave 1.0 to a finding that invented a robot-arm fault.

**Retrieval evaluation** ([`evaluation/retrieval.py`](evaluation/retrieval.py), cases in `retrieval_cases.json`) writes [`evaluation/RETRIEVAL.md`](evaluation/RETRIEVAL.md): recall@3/5, MRR, citation accuracy and context recall with one technique added per row, and `graph_lookup` against plain retrieval on multi-hop questions. Vectors on the raw query (Phases 1-8) gave MRR 0.61 and recall@5 60%; the full pipeline gives 0.95 and 92%. On agent-style queries MRR went from 0.08 to 1.00. On 8 multi-hop cases `graph_lookup` finds 100% of the linked incidents, plain retrieval 62.5%. `evaluate.py` also reports citations removed by the check and missing document ids named in findings. With the real model the expected SOP now comes back in 86% of the graph evaluation's cases (47% in Phase 7).

With the Langfuse keys set, every case is traced (environment `evaluation`, one session per run) and its checks and judge scores are attached to its trace as Langfuse scores.

Read the LLM column, not the demo one: in demo mode the tool calls are scripted and the findings come from the same rules the labels were checked against, so it mainly proves the graph's wiring. Limitations: synthetic data and labels, the defect type comes from the event (no vision model), the signal check matches keywords, and scores do not imply production readiness.

## Run locally

### Prerequisites

- Python 3.11 or 3.12
- Docker / Docker Compose (optional, for full stack + n8n)

### Quick start (venv)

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

### Docker Compose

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

`DEMO_MODE=true` (the default) runs the specialists on a scripted model (`provider: demo_scripted`): no GPU and no keys. The real graph, tools, SQL, RAG, routing, checkpointing, and approval flow still execute.

`EQUIPMENT_MODE=local docker compose up -d api` runs the equipment specialist inside the API again instead of on `equipment-agent`.

`DEMO_MODE=false` runs the specialists (the remote equipment agent too) on a real model through any OpenAI-compatible server at `LLM_BASE_URL`: `docker compose --profile gpu up -d vllm` (Qwen2.5-3B-Instruct AWQ on an NVIDIA GPU), then `DEMO_MODE=false docker compose --profile gpu up -d api`. Without a GPU, point `LLM_BASE_URL` at Ollama's `/v1` and set `LLM_MODEL`. The model picks the tool calls and writes each finding as JSON, which is validated with one repair attempt; severity and routing stay deterministic.

### Kubernetes (kind)

The same stack runs on a local [kind](https://kind.sigs.k8s.io/) cluster, as plain manifests (`deploy/k8s/`) or as a Helm chart (`deploy/helm/paintops/`), behind a Traefik Ingress at `http://paintops.localhost:8090`. There the API only queues runs in a Postgres table (`RUN_EXECUTOR=queue`), and a separate worker Deployment (`python -m app.worker`) runs them, so the API (autoscaled on CPU) and the workers scale separately. vLLM stays on the host GPU. Steps and exercises (autoscaling, rolling update, rollback, worker drain): [`deploy/README.md`](deploy/README.md).

### Public demo and CI/CD

Every pull request runs the lint, the tests (SQLite and Postgres), the web build, a demo-mode evaluation gate, Helm lint, and builds and scans the four images for x86 and Arm. Merges to `main` and `v*` tags publish them to GitHub Container Registry ([`ci.yml`](.github/workflows/ci.yml)).

The public demo is designed for free hosting: the UI on Vercel, and the rest on one Oracle Always Free VM with k3s and the same Helm chart. It uses the scripted model, is read-only (`PUBLIC_READ_ONLY=true`: the API refuses writes without the key), is rate limited per visitor, and a job resets it every 6 hours. Setup and secrets checklist: [`deploy/oracle/README.md`](deploy/oracle/README.md).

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
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\python.exe evaluation\evaluate.py --gate   # what CI requires
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode demo
# The same with the equipment specialist over A2A (agent and data endpoints start in-process):
$env:EQUIPMENT_MODE="a2a"; .\.venv\Scripts\python.exe evaluation\evaluate.py --mode demo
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
- No login or roles: anyone who can open the UI can review and start demo scenarios, unless `PUBLIC_READ_ONLY=true`.
- In Compose, runs are asyncio tasks inside one API process: a run in progress when the API stops stays `processing`. On Kubernetes a stopping worker hands its runs back to the queue; a worker killed outright (OOM, node lost) leaves its job `running` (see `docs/PROGRESS.md`).
- The vision model is trained and tested on synthetic images only; real panel photos would need real labelled data.
- With the real 3B model, findings can state facts no tool returned and the base model sometimes skips its tools; the evaluation measures both (see [`evaluation/RESULTS.md`](evaluation/RESULTS.md)). The fine-tuned model calls its tools every time but misses more signals and can get computed numbers wrong. Severity and routing do not depend on the model's text.

## What comes next

The plan ends with the capstone: one full shift scenario, the final docs and a recorded demo.

## Spec

Build plan: [`docs/MASTER_PLAN.md`](docs/MASTER_PLAN.md); progress: [`docs/PROGRESS.md`](docs/PROGRESS.md); demo script: [`docs/DEMO.md`](docs/DEMO.md).
