# PaintOps progress log

The running record of the build, one entry per phase. Read this together with
[`MASTER_PLAN.md`](MASTER_PLAN.md) at the start of every chat. The last commit of each
phase updates this file: its status, what was built, decisions and deviations agreed,
known gaps handed to later phases, and the "Next phase: start here" section.

## Status

| Phase | Name | Status | PR |
|---|---|---|---|
| 0 | Foundations and bug fixes | ✅ merged | [#1](https://github.com/Chinmoy-04/paintops/pull/1) |
| 1 | Multi-agent LangGraph | ✅ merged | [#2](https://github.com/Chinmoy-04/paintops/pull/2) |
| — | Plan handoff setup | ✅ merged | [#3](https://github.com/Chinmoy-04/paintops/pull/3) |
| 2 | Async runs, streaming, inspection API | ✅ merged | [#4](https://github.com/Chinmoy-04/paintops/pull/4) (labs simplified in [#5](https://github.com/Chinmoy-04/paintops/pull/5)) |
| 3 | React control-room UI | ✅ merged | [#7](https://github.com/Chinmoy-04/paintops/pull/7) |
| 4 | Docker stack | ✅ merged | [#11](https://github.com/Chinmoy-04/paintops/pull/11) |
| 4A | 3D plant view (added 2026-12-08) | ✅ merged | [#12](https://github.com/Chinmoy-04/paintops/pull/12) |
| 5 | vLLM and real tool-calling agents | ✅ merged | [#13](https://github.com/Chinmoy-04/paintops/pull/13) |
| 5A | Real 3D models (added 2026-12-09) | ✅ merged | [#15](https://github.com/Chinmoy-04/paintops/pull/15) |
| 6 | n8n workflows | ✅ merged | [#17](https://github.com/Chinmoy-04/paintops/pull/17) |
| 7 | v2 milestone: evaluation, docs, demo | ✅ merged | [#18](https://github.com/Chinmoy-04/paintops/pull/18) · tag `v2.0` |
| 7A | Equipment specialist on Microsoft Agent Framework, over A2A (added 2026-12-08) | ✅ merged | [#19](https://github.com/Chinmoy-04/paintops/pull/19) |
| 8 | Observability and continuous evaluation | ✅ merged | [#20](https://github.com/Chinmoy-04/paintops/pull/20) |
| 9 | Advanced RAG and a knowledge graph | ✅ merged | [#21](https://github.com/Chinmoy-04/paintops/pull/21) |
| 10 | Agent memory, self-critique, dynamic planning | ✅ merged | [#22](https://github.com/Chinmoy-04/paintops/pull/22) |
| 11 | Vision defect model | ✅ merged | [#23](https://github.com/Chinmoy-04/paintops/pull/23) (Ollama path removed in [#24](https://github.com/Chinmoy-04/paintops/pull/24)) |
| 12 | Fine-tuning the local LLM | ✅ merged | [#25](https://github.com/Chinmoy-04/paintops/pull/25), [#26](https://github.com/Chinmoy-04/paintops/pull/26) |
| 13 | Kubernetes | ✅ merged | [#27](https://github.com/Chinmoy-04/paintops/pull/27) |
| 14 | CI/CD and free public deployment | 🔶 merged, public URL not live yet | [#28](https://github.com/Chinmoy-04/paintops/pull/28), test fix [#29](https://github.com/Chinmoy-04/paintops/pull/29) |
| 15 | Capstone | ✅ merged | [#30](https://github.com/Chinmoy-04/paintops/pull/30) · tag `v3.0` |

## Phase 0 — Foundations and bug fixes ✅

PR: [#1](https://github.com/Chinmoy-04/paintops/pull/1) · branch `v2/00-foundations`

Built:
- Bug fixes: `apply_decision` marks the investigation failed (with an audit row) when
  resuming the graph throws; validation errors end the run in a `record_invalid` node
  (status `invalid`); a recurrence count of 0 is no longer turned into 1; deprecated
  `datetime.utcnow()` replaced.
- New tables: `booths`, `telemetry_readings`, `maintenance_logs`, `material_batches`,
  `investigation_steps` (for stream replay). `investigations` gains `findings_json` and
  `revision_count`.
- Defect types `fisheye_craters` and `color_mismatch` added.
- `app/database/seed.py`: a deterministic synthetic plant (1 plant, 3 lines, 9 booths,
  48 h telemetry, maintenance, batches, events) with planted patterns for the
  specialists to find. Replaces `data/synthetic_events.json`.
- SOPs 007–010 added; hero example moved to `PAINT-LINE-01` / `BOOTH-03`.
- `.dockerignore` added.

Tests: 29 passing.

## Phase 1 — Multi-agent LangGraph ✅

PR: [#2](https://github.com/Chinmoy-04/paintops/pull/2) · branch `v2/01-multi-agent` ·
lesson [`learn/01-langgraph-multi-agent.md`](learn/01-langgraph-multi-agent.md)

Built:
- Graph: `intake → triage → plan_investigation =Send⇒ environment / equipment / process
  specialists (parallel) → synthesise → route_decision → record_observation |
  draft_ticket → human_review → create_ticket | record_rejection | draft_ticket (revise)
  → notify`.
- Specialists are compiled subgraphs (`agent → tools → report`) built from
  `SpecialistSpec` in `app/graph/specialists/base.py`, with private state, a 4-round tool
  cap and a `RetryPolicy` on the model call. A specialist that still fails after retries
  becomes a `status="failed"` Finding instead of failing the investigation.
- Tools in `app/tools/plant_context.py` query the synthetic plant (telemetry,
  maintenance, defect mix, material batch) plus SOP search. A tool that never ran is
  reported as "not checked", never as "nothing found".
- Which specialists run is a deterministic defect → specialists map
  (`app/graph/specialists/__init__.py::plan_for`); `process` always runs.
- `findings` uses an `operator.add` reducer so parallel results merge.
- Severity stays deterministic: findings can only lift low → medium.
- `human_review` accepts approved / rejected / revise; the revise loop is capped at 2.
- `notify` writes a `notification_outbox` row.
- `DEMO_MODE` uses `ScriptedChatModel` (`app/services/llm.py`), a real LangChain chat
  model that plays back tool calls.

Tests: 40 passing (29 existing + 11 new). Evaluation scores unchanged.

## Phase 2 — Async runs, streaming, inspection API ✅

PR: [#4](https://github.com/Chinmoy-04/paintops/pull/4) · branch `v2/02-streaming-api` · labs
[`L1`](learn/labs/01-langgraph-basics/README.md),
[`L2`](learn/labs/02-async-streaming/README.md) · lesson
[`learn/02-async-streaming-api.md`](learn/02-async-streaming-api.md)

Built:
- Labs L1 (LangGraph: state, nodes, edges, conditional edge, checkpointer) and L2
  (`async/await`, tasks, queues, an SSE endpoint read with `curl`). Both run, neither
  uses PaintOps code.
- `AsyncSqliteSaver` opened in the FastAPI lifespan through
  `app/graph/builder.py::open_graph` (an async context manager). `get_compiled_graph()`
  raises if the graph is not open. The nodes stay synchronous; LangGraph runs them in
  worker threads under `astream`.
- `app/services/run_manager.py::RunManager`: each run (start or resume) is an asyncio
  task streaming `astream(stream_mode=["updates","custom"], subgraphs=True)`. Every
  item becomes a step (`run_started`, `node`, `tool_call`, `tool_result`, `interrupt`,
  `run_finished`/`run_failed`), stored with `add_investigation_step` (per-investigation
  `seq`) and then published to per-investigation subscribers and the plant-wide feed.
  A failed run marks the investigation `failed` with an `investigation_failed` /
  `resume_failed` audit row; it never raises out of the task.
- Specialists emit `tool_call` / `tool_result` custom events with `get_stream_writer()`
  (`app/graph/specialists/base.py`).
- Endpoints: `POST /api/events` (202 at once, 200 for a replay, response has
  `stream_url`); `GET /api/investigations/{id}/stream` (SSE: subscribe, replay stored
  steps, then live; event id = seq; `Last-Event-ID` / `?after_seq=`; ends with an
  `end` event when no run is in progress); `/steps`; `/history` (checkpoints newest
  first, with interrupts and full state values); `GET /api/graph` (nodes and edges,
  plus each specialist subgraph); `/api/tickets`; `/api/stats`; `/api/booths`;
  `POST /api/scenarios/{name}` (`booth03_orange_peel`, `line02_fisheye`, `booth07_dust`,
  `booth08_minor`; seeds the plant if empty; `app/services/scenarios.py`);
  `GET /api/events/stream` (live plant-wide feed, no replay).
- Decision endpoint and `DecisionRequest` accept `revise`; a third revise returns 409.
  The endpoint waits for the short resumed run; `asyncio.shield` keeps the run alive
  if the client disconnects.
- `X-PaintOps-Key` (`app/api/security.py`, `secrets.compare_digest`) on
  `POST /api/events` and `POST /api/scenarios/{name}`. Key from `PAINTOPS_API_KEY`
  (default `paintops-dev-key`, with a startup warning while the default is used).
- CORS narrowed to `CORS_ORIGINS` (default: Vite dev server on 5173), `GET`/`POST`,
  headers `Content-Type`, `X-PaintOps-Key`, `Last-Event-ID`.
- `scripts/run_example_event.py` runs the graph through the RunManager.

Tests: 51 passing (40 existing, 2 of them ported to the async service, plus 11 new
API tests: 202 at once, key check, stream order/replay/`Last-Event-ID`, history,
revise and its cap, scenarios, booths, stats, graph, plant feed, CORS). Checked live
with uvicorn and `curl` on a throwaway database: scenario → stream → revise → approve
→ ticket.

Decisions (within the plan's scope, no new libraries):
- SSE uses FastAPI's built-in `fastapi.sse.EventSourceResponse` (FastAPI 0.162), so no
  SSE package was added.
- Read endpoints and the decision endpoint have no key: the browser UI calls them and
  the plan has no login (out of scope). The key is on the routes that create work.
- A stream closes with `end` when the investigation is idle (including waiting for
  review); clients reconnect after a decision.

## Phase 3 — React control-room UI ✅

PR: [#7](https://github.com/Chinmoy-04/paintops/pull/7) · branch `v2/03-web-ui` · lab [`L3`](learn/labs/03-react-basics/README.md) · lesson
[`learn/03-react-control-room.md`](learn/03-react-control-room.md) · design records
[`PRODUCT.md`](../PRODUCT.md), [`DESIGN.md`](../DESIGN.md)

Built:
- Lab L3 (`docs/learn/labs/03-react-basics/`): a tiny Vite + React + TypeScript app with
  a component, state, `useEffect` fetching `public/planets.json`, and one custom React
  Flow node. No PaintOps code. Its "things to break" were each tried.
- `web/`: Vite 8, React 19, TypeScript, Tailwind 4, shadcn/ui (`base-nova`, Base UI),
  `@xyflow/react` 13, TanStack Query 5, Motion 15. One dark theme.
- Screens: **Control room** with a *Shift view* (stat strip, booth floor with latest
  telemetry per booth, recent investigations filterable by booth, live plant feed) and a
  separate *Demo view* (the four scenarios, each opens its live graph); **Investigation**
  (live graph from `/api/graph` coloured by the run, animated nodes and lane particles,
  node panel with every step and tool call, replay scrubber with play/pause/live, findings
  with confidence and evidence, approve / revise / reject with the revision cap);
  **Review inbox**; **Tickets** (expandable rows); **Workflows** (the graph and the three
  specialist subgraphs, with what each node does).
- `web/src/lib/graph.ts`: layered layout (revise loop ignored for ranking) and
  `deriveRun`, a pure function of the graph plus the first N steps; replay just changes N.
- `web/src/lib/sse.ts`: `EventSource` with one listener per step kind (named events),
  closed on `end`, seq-deduplicated; `catchUp()` fetches steps stored by a decision's
  resumed run. `usePlantFeed` for `/api/events/stream`.
- Streamlit removed: `ui/dashboard.py`, the `ui` Compose service, the `streamlit`
  dependency; README points at `web/`.

Tests: 51 passing (no Python changes). `npm run build` and `npm run lint` clean; the
impeccable detector reports no findings. Checked in the browser against a throwaway
database: scenario → live graph (parallel specialists, particles) → pause at review →
revise (`x2`, "rev 1") → approve → ticket on Tickets; replay to step 11 shows the three
specialists running; Shift view, inbox, tickets, workflows; 375 px mobile layout.

Decisions (agreed in this chat):
- **PRODUCT.md and DESIGN.md added** at the repo root (the `impeccable` design skill's
  product and design records), written once with no extra design rounds.
- **Control room has two views**, Shift and Demo, so scenario launching never clutters
  the engineer's view (your answer: "one for demos and one for the shift quality
  engineer"). Still five screens.
- **Workflows** shows the LangGraph workflows (`/api/graph`); n8n workflows arrive in
  Phase 6.

Decisions (within the plan, no new libraries):
- Routing is a 30-line hash router (`web/src/lib/router.ts`): the plan's library list has
  no router.
- Icons are `lucide-react` and the font is Geist, both installed by the shadcn template.
  The one Magic UI component is `number-ticker` (uses Motion, no new dependency).
- `/history` is not used by the UI (replay uses the stored steps), so it was not trimmed.
- The UI reads the API's naive timestamps as UTC (the models store UTC without a zone).

## Phase 4 — Docker stack ✅

PR: [#11](https://github.com/Chinmoy-04/paintops/pull/11) · branch `v2/04-docker` · lab `learn/labs/04-docker-basics/` · lesson
`learn/04-docker-stack.md` (both local only)

Built:
- Lab L4: a Python counter + Redis in a 2-service Compose file (layers and cache, a
  named volume surviving `down`, service-name DNS on a private network). No PaintOps code.
- `Dockerfile` (API), two stages: `builder` installs CPU-only PyTorch, then the
  dependencies read from `pyproject.toml`, into `/opt/venv`; `runtime` is a clean
  `python:3.12-slim` with the venv, `app/`, `scripts/`, `data/sops`, running as user
  `paintops`, with a `/health` `HEALTHCHECK`. 2.8 GB (torch + chromadb).
- `web/Dockerfile`: `deps` (`npm ci`), `dev` (Vite dev server), `build`
  (`VITE_API_BASE` / `VITE_PAINTOPS_KEY` as build args), `runtime` (`nginx:1.29-alpine`
  + `dist/`, 94 MB). `web/.dockerignore` added.
- `docker-compose.yml` (project name `paintops`): `postgres` (17-alpine, healthcheck, no
  published port), `init` (one-shot: `seed_db.py` + `build_sop_index.py`), `api` (:8000,
  starts after `init` exits 0), `web` (:8080), `n8n` (:5678), `mailpit` (:8025, SMTP
  `mailpit:1025`), `vllm` (`--profile gpu`, :8001, NVIDIA device reservation, model from
  `VLLM_MODEL`, default `Qwen/Qwen2.5-3B-Instruct`). Volumes `pgdata`, `index` (Chroma
  index + Hugging Face cache, shared by `init` and `api`), `n8n`, `hf-cache`.
- `docker-compose.dev.yml` for `docker compose watch`: API `sync+restart` on `app/` and
  `scripts/`, `rebuild` on `pyproject.toml`; web switches to the `dev` stage on :5173,
  `sync` on `src/` and `public/`, `rebuild` on `package.json` / lock file.
- Postgres for data **and** checkpoints: `app/graph/builder.py::_open_checkpointer`
  uses `AsyncPostgresSaver` on an `AsyncConnectionPool` (and `setup()`) when
  `DATABASE_URL` is Postgres, otherwise the old `AsyncSqliteSaver` file.
  `postgres_conninfo()` maps the SQLAlchemy URL to a libpq one. New dependencies:
  `langgraph-checkpoint-postgres`, `psycopg[binary]`.
- Tests can run on Postgres: `PAINTOPS_TEST_DATABASE_URL` makes `tests/conftest.py` use
  it, dropping business tables and emptying checkpoint tables before each test.
- `.github/workflows/ci.yml`: pytest on SQLite and on Postgres (service container),
  web `npm ci` + lint + build, `docker compose config` + `docker compose build`.
- `scripts/seed_db.py` hides the database password in its output. README and
  `.env.example` describe the Compose stack.

Tests: 56 passing on SQLite locally (51 + 5 for `postgres_conninfo`); the 51 earlier
tests also pass against Postgres, run in a Linux container on the stack network. Checked
live: cold build (about 3 min) and `up` with every service healthy; scenario → review →
approve → ticket over the API with 36 checkpoints in Postgres; the UI on :8080 ran
`line02_fisheye` live with no console errors; data survives `down`/`up`, re-seeding adds
0 rows; `watch` synced an API edit (live in 4 s) and a web edit (served by Vite); a
clean `git clone` with empty volumes came up healthy and ran `booth07_dust`; n8n and
Mailpit answer.

Decisions (within the plan, no new services):
- Docker Desktop 4.102 was installed on `D:\Docker\DockerDesktop` (WSL 2 data in
  `D:\Docker\wsl`) at your request. A leftover socket from an earlier install blocked
  its start; its folder was moved to `%LOCALAPPDATA%\docker-secrets-engine.old-20261115`.
- The browser calls the API directly on :8000 (no nginx proxy); CORS allows :8080 and
  :5173.
- Business data and checkpoints share one Postgres database. n8n keeps its own SQLite in
  its volume (the plan does not move it).
- PyTorch in the API image is the CPU build; the GPU is for vLLM only.
- `vllm` is defined and its config validated, but its image was not pulled or run here:
  GPU passthrough and the model choice are Phase 5.

## Phase 4A — 3D plant view ✅

PR: [#12](https://github.com/Chinmoy-04/paintops/pull/12) · branch `v2/04a-3d` · lab `learn/labs/04a-3d-basics/` · lesson
`learn/04a-3d-plant-view.md` (both local only) · film `learn/media/04a-booth-tour.mp4`
(local only)

Built:
- Lab L4A: an R3F scene (meshes, lights and shadows, `useFrame`, click and hover on a
  mesh, orbit controls) and a walkthrough of the `teardown` V8 example (`kin.js` vs
  `engine.js`). No PaintOps code.
- `teardown` toolkit cloned to `docs/learn/tools/teardown` (git-ignored), pinned to
  `a91262a`; its build, capture and sound scripts were read before `npm ci` (no network
  calls of their own). Playwright's Chromium, ffmpeg and Python all work on Windows.
- `three` 0.187.0, `@react-three/fiber` 9.8.2, `@react-three/drei` 10.7.9 (exact pins;
  `@types/three` 0.187.0).
- **3D plant floor** (`web/src/components/plant3d/PlantFloor3D.tsx`): a 2D/3D toggle on the
  Shift view's booth floor. Three lines as conveyors through their booths; each booth
  coloured by state (running > needs review > last run done/failed > idle, with a legend)
  and a state band on its front; taped corners on booths that need review; rings pulse out
  of a booth when a step of one of its investigations arrives on `/api/events/stream`;
  orbit/zoom/pan; clicking a booth (or its visually hidden keyboard button) selects it,
  filters the investigations table as before, and opens a panel with telemetry, recent
  investigations and "Open close-up". Lazy chunk (three.js only downloads on 3D; main
  bundle +1 KB); `frameloop="demand"`; 2D is the default, the only view without WebGL,
  and the default on screens under 768 px; the 3D choice is remembered.
- `web/src/lib/three-colors.ts` (DESIGN.md oklch tokens to `THREE.Color` via a canvas
  pixel) and `web/src/lib/webgl.ts` (WebGL and reduced-motion checks, no three import).
- **Booth close-up** (`web/sims/booth/`, built to `web/public/sims/booth.html`, 793 KB):
  `kin.js` (line speed → conveyor-tracking reciprocators, gun speed capped at 0.8 m/s,
  pass overlap, film build ∝ 1/line speed against a spec band per coat, bodies per hour,
  dwell), `booth.js` (cut-away downdraft booth, skid conveyor, car shells with wet
  clearcoat past the gun line, two side reciprocators and one overhead, spray fans that
  fire only over a body, downdraft particles at the measured airflow, defect marker),
  `stage.js`, `console.js` (DESIGN.md colours, Geist), `script.js` (the tour),
  `live.js` (slider, views, orbit, zoom, auto tour when idle, quality tiers, API reads
  every 15 s), `film.js` + `film/` (pure `render(t)`), `score.py`. `?booth=` and `?api=`
  in the URL. `web/sims/README.md` has the build commands.
- **Film:** a 29 s tour (1920 × 1080, 60 fps) with its score (-14 LUFS, true peak
  -2.8 dBFS), reviewed on contact sheets; kept on disk for Phase 15, not committed.

Tests: 56 passing (no Python changes). `npm run lint` and `npm run build` clean. Checked
in the browser against the Compose API: the 3D floor reacted to a live `booth07_dust` run
(pulse, then yellow "needs review"); a booth click showed its telemetry and the close-up
opened from it with the same readings (BOOTH-05: 22.8 °C, 49.5 %, 2.01 m/s, 126 Pa);
dragging line speed to 6.5 m/min capped the guns, dropped overlap to 46 % and film to
9 µm (thin); an unreachable API shows a note and no numbers; 375 px keeps 2D; the
rebuilt `web` image serves `/sims/booth.html` on :8080.

Decisions (agreed in this chat):
- **3D agent graph dropped** after the preview (your answer: "Drop it"). It was built as a
  2D/3D toggle on the Investigation page, then removed; nothing of it was committed.

Decisions (within the plan, no new libraries):
- The plant feed's items have no booth id (and 4A has no backend changes), so the floor
  maps `investigation_id` → booth through the investigations list and refetches it for an
  unknown id.
- "Running" needs `active_runs > 0` from `/api/stats`, so an investigation left
  `processing` by an API restart does not show as running.
- Booth labels are canvas textures, not drei `<Html>` (which dropped a label and logged
  React unmount races in the preview).
- The close-up page is a separate esbuild bundle from the toolkit, so it carries the
  toolkit's `three` 0.186.1 (the app uses 0.187.0). Fonts: Geist (from the web app's
  `@fontsource-variable/geist`) and JetBrains Mono (inlined by the toolkit).
- The booth's dimensions and paint parameters are synthetic but physically consistent; the
  defect marker's position on the body is illustrative (events record only the type), and
  the page says so. The film's API panels show a labelled synthetic snapshot.
- No post-processing in the close-up (integrated GPU); quality tiers lower the pixel ratio
  and then turn shadows off when frames run slow.

## Phase 5 — vLLM and real tool-calling agents ✅

PR: [#13](https://github.com/Chinmoy-04/paintops/pull/13) · branch `v2/05-vllm` · lab `learn/labs/05-llm-basics/` · lesson
`learn/05-vllm-real-agents.md` (both local only)

Built:
- Lab L5: chat completions, a hand-written tool-calling loop, and structured output
  (validate + one repair, then vLLM's schema-guided decoding) against the local server.
  No PaintOps code.
- GPU passthrough verified first: `nvidia/cuda:12.8.1-base` runs `nvidia-smi` and sees the
  RTX 5060 Laptop GPU (driver 616.64) through Docker Desktop.
- `vllm` service: `vllm/vllm-openai:latest` (v0.35.0 when pulled) serving
  `Qwen/Qwen2.5-3B-Instruct-AWQ`, `--gpu-memory-utilization=0.70`,
  `--enable-auto-tool-choice --tool-call-parser=hermes`. About 5.7 GB of GPU memory in use.
- `get_chat_model` returns `ChatOpenAI(base_url=LLM_BASE_URL, model=LLM_MODEL)` when
  `DEMO_MODE=false` (timeout 60 s, client retries off: the agent's `RetryPolicy` retries).
  New setting `LLM_BASE_URL` (default `http://localhost:8001/v1`; Compose sets
  `http://vllm:8000/v1`); `LLM_MODEL` now defaults to the vLLM model id. New dependency
  `langchain-openai`.
- Compose: `DEMO_MODE` is overridable (`DEMO_MODE=false docker compose --profile gpu up`);
  `LLM_MODEL` follows `VLLM_MODEL`.
- With a real model, each specialist's `report` asks the model for its finding as JSON
  (`draft_finding`), validates it against `FindingDraft` (hypothesis, confidence 0–1,
  1–8 evidence lines), repairs once with the validation error, and otherwise records a
  `failed` Finding. Code still adds `Not checked: <tool>` lines, tool calls, SOP references
  and the provider. Demo mode is unchanged.
- Real run, 3 scenarios through the Docker stack: all 8 findings valid on the first try,
  tools called with sensible arguments, investigations reached `awaiting_approval`.

Tests: 62 passing (6 new in `tests/test_llm_provider.py`: the provider switch, a valid
model finding, one repair, honest failure after the repair, JSON inside prose, and the
dropped unanswered tool call).

## Phase 5A — Real 3D models ✅

PR: [#15](https://github.com/Chinmoy-04/paintops/pull/15) · branch `v2/05a-models` · lab `learn/labs/05a-gltf-basics/` · lesson
`learn/05a-real-3d-models.md` · film `learn/media/05a-booth-tour.mp4` (all local only) ·
credits [`CREDITS.md`](../CREDITS.md)

Built:
- Lab L5A: a toy car built as a `.glb` by a script (in centimetres, named parts, too dense,
  an unused material), loaded with drei's `useGLTF`; node tree, scaling to metres from the
  bounding box, hiding and recolouring parts, `gltf-transform inspect` and `optimize`
  (626 KB → 66 KB), and why `optimize` must keep joins and flattening off for parts that
  move. Plus a model inspector page and the joint circle-fit script used in this phase.
- The four downloads (your Sketchfab account), each licence re-checked: all CC BY 4.0,
  commercial use allowed. Unzipped into `web/models-src/` (git-ignored, 65 MB) after listing
  each zip. Every file inspected (node tree, materials, size, a look in the inspector).
- **Robot joints:** the parts *are* separate nodes, but 17 flat siblings with their
  vertices in place (no hierarchy, no pivots). The three pitch joints were found by circle
  fits to the joint housings (each from both links it joins; they agree within 2 cm); links
  0.469 m. Not a stop-and-ask case: posable once the hierarchy is rebuilt (below).
- `web/scripts/models/prepare.mjs` (`@gltf-transform/core` + `cli` 4.5.1, pinned dev
  dependencies): keeps only the parts used, bakes transforms (normals by the
  inverse-transpose), sets units, facing and origin, then `optimize` (meshopt, WebP 512 px;
  join, flatten, instancing and palettes off). `tree.mjs` prints a download's node tree.
  - `public/sims/ace-shell.glb` (34 KB): the four painted panels, 4.6 × 1.42 × 1.8 m.
  - `public/sims/paint-robot.glb` (100 KB): `Robot > Base, J2 > Link1, J3 > Link2,
    J4 > Wrist`, stand and gripper dropped, normal map dropped, gun mount in
    `J4.userData.flange`; the forearm's printed model name painted out of the texture.
  - `public/sims/spray-gun.glb` (19 KB): 0.28 m, origin at the back of the barrel.
  - `public/models/cars.glb` (309 KB): ten bodies, one node each, facing +x; one (the
    Coupe) had a yawed mesh, aligned by its footprint's principal axis and flipped by eye.
  - Total 462 KB (budget: 1.5 MB each, 4 MB in all).
- **Booth close-up:** `models.js` loads the three models (`GLTFLoader` + `MeshoptDecoder`);
  `build.json` `external` keeps them out of `booth.html` (864 KB, budget 1 MB) and serves
  them next to it; the film build embeds them. The Ace shell replaces the extruded sedan
  (wet/dry split and gloss unchanged). Two robots on 1.15 m pedestals replace the side
  reciprocators: `kin.js` `armAngles` (new, pure) solves the two-link IK so the nozzle
  runs the reciprocators' stroke, the wrist keeping the gun level. The overhead
  reciprocator stays, with the gun model on its carriage. The defect marker is placed by
  a ray cast onto the shell (door or hood). Credits on the page (all three models, licence,
  "modified").
- **3D plant floor:** `Traffic` in `PlantFloor3D.tsx`: cars from the pack (neutral grey,
  two-thirds size so the longest fits a booth) ride each conveyor at 0.5 m/s, entering and
  leaving at its ends; lazy-loaded with the floor in their own `Suspense`; with reduced
  motion they stand still and the demand frameloop draws only on change. Conveyors run
  3.5 m past their outer booths so the cars are seen (line names moved beside each
  conveyor's start). Credits and "illustrative traffic, not line data" under the floor
  (`ControlRoom.tsx`).
- `CREDITS.md` (title, author, link, licence, changes per model); `web/sims/README.md`
  (models, `models.js`, `armAngles`, rebuild commands). `web/.dockerignore` excludes
  `models-src`.
- Film re-recorded: 29 s, 1600 × 900 at DPR 1.2, 60 fps, with its score; contact sheet
  checked.

Tests: 62 passing (no Python changes). `npm run lint` and `npm run build` clean (main
bundle +0.6 KB; the lazy 3D chunk +74 KB for the glTF loader). Checked:
- Readouts equal Phase 4A's: `readouts`, `stroke01`, `bodiesAt` compared with `main`'s
  `kin.js` at every 0.05 m/min for three coats plus stroke and conveyor samples: 646
  checks, 0 differences (6.5 m/min: guns capped at 0.8 m/s, overlap 46%).
- `armAngles` reaches six targets to 1e-16; rest pose gives zero angles.
- In the page: the side nozzles' world position over 4 s is x = −0.4000, |z| = 1.1700
  every frame, y 0.775–1.884 (the stroke less the reversal zones).
- Frame time at the top tier (2048 shadows, DPR 2) and the lowest (no shadows, DPR 1):
  6.1 ms average, p95 6.2 ms (display-capped), 149 draw calls, 64k triangles; left alone
  the page stays on the top tier.
- Floor, headless Chromium: the canvas changes over 1 s; with reduced motion it is
  identical; no console errors. In the pane: cars visible, credits under the floor, no
  errors; the marker on the hood (orange peel) and on the door (runs/sags).

Decisions (within the plan, no new libraries or services):
- The robot's author is **Andrey 3D** (sketchfab.com/Andrey3Ds), as its licence file says;
  the plan said "AndreyUEDev" (corrected in `MASTER_PLAN.md`).
- The robot's texture printed "KR Delta 40 PR" on the forearm, which reads like a real
  maker's product line (the plan excludes real-product models): the two strips are painted
  out with the panel white. Credited as modified.
- `sharp` (image editing for that texture) is the gltf-transform CLI's own dependency,
  loaded through the CLI's module path rather than added to `package.json`.
- The Ace '11 (3.84 m) is stretched ×1.2 in length to `kin.js`'s 4.6 m body, so the
  readouts (dwell time uses the body length) stay Phase 4A's.
- The robot is used at its own scale (reach 0.94 m), on 1.15 m pedestals 0.45 m along the
  line from the stroke, the nozzle 27 cm from the body side (the reciprocator gun was 48 cm):
  a robot with a longer reach would not fit between the body and the booth wall.
- Floor cars at two-thirds scale and neutral grey (colour on the floor means booth state);
  speed 0.5 m/s labelled illustrative. Conveyors extended 3.5 m at each end (the booths
  hide everything else).
- The Docker images were not rebuilt locally (Docker Desktop was not running); the PR's CI
  `compose` job builds them.

## Phase 6 — n8n workflows ✅

PR: [#17](https://github.com/Chinmoy-04/paintops/pull/17) · branch `v2/06-n8n` · lab `learn/labs/06-n8n-basics/` · lesson
`learn/06-n8n-workflows.md` (both local only)

Built:
- Lab L6: a webhook → Set → HTTP Request (Header Auth credential) → IF → Respond workflow
  against a tiny made-up weather server, built by hand or imported; checked on n8n 3.5.5.
  No PaintOps code.
- **Outbox API** (`app/api/notifications.py`, all behind `X-PaintOps-Key`):
  `GET /api/notifications?status=&limit=` (oldest first, each with an email `subject` and
  `text` from `app/services/notifications.py`), `POST /api/notifications` (queues
  `approval_escalation` only: 201 new, 200 already queued, 404 unknown investigation),
  `POST /api/notifications/{id}/sent` (repeat-safe), `/failed` (third failure → `failed`).
  New setting `WEB_BASE_URL` (default `http://localhost:8080`) for the link in each email.
- **"Approval needed"**: `draft_ticket` queues `approval_needed` (once per investigation:
  a revision does not queue another).
- **Five workflows** in `n8n/workflows/` (fixed ids), all failures routed to the error
  workflow:
  - *Event ingestion* (`POST /webhook/paintops-event`): the webhook requires
    `X-PaintOps-Key` (403 otherwise); missing required fields → 400 listing them; posts to
    `/api/events` with the key credential and returns the API's status and body (202, 200
    replay, 422); API down → 503.
  - *Notifications to Mailpit* (every 30 s): pending rows → Send Email (recipient by kind:
    reviewers, shift lead, quality team) → mark sent, or failed on an SMTP error.
  - *Approval escalation* (every 5 min): investigations awaiting approval for more than 30
    min (set in the *Escalation rule* node) get one `approval_escalation`.
  - *Line simulator* (every 2 min, **off by default**): starts a random demo scenario.
  - *Workflow errors* (Error Trigger): emails `n8n-admin@paintops.local` with the
    workflow, failed node, error and execution link.
- **Auto-import**: `n8n/start.sh` is the container's entrypoint (under `tini`): starts n8n,
  waits for `/healthz/readiness`, writes the API-key and Mailpit credentials from the
  environment, imports them and the workflows, and publishes ingestion, notifications,
  escalation and errors. `n8nio/n8n` pinned to `3.5.5`; `N8N_DIAGNOSTICS_ENABLED=false`.
  `.gitattributes` keeps `*.sh` LF on Windows checkouts.
- **API key out of the browser bundle**: `VITE_PAINTOPS_KEY` removed. The Demo view posts
  to `/api/scenarios/…` on its own origin; nginx (`web/nginx/default.conf.template`, key
  filled in from the container environment) or the Vite dev proxy (`vite.config.ts`,
  `PAINTOPS_API_KEY` / `PAINTOPS_API_PROXY`) adds the header. Only scenario POSTs are
  proxied.
- README: n8n section and service table rewritten; the webhook example sends the key.

Tests: 63 passing (1 new: the outbox routes end to end — key required, rendering, 201/200
escalation, sent/failed, the three-strike rule; 2 updated for `approval_needed`).
`npm run lint` and `npm run build` clean; the built bundle has no key. Checked on the
Docker stack (demo mode): every row of the lesson's table — ingestion 403/400/422/202/200/503,
all four email kinds in Mailpit with the right recipients, escalation of six old
investigations and none twice, the error email with the API down, three-strike failure
with Mailpit down, the simulator starting a scenario, the Demo button through nginx (202,
no console errors), the Vite proxy, and a fresh n8n volume (published 54 s after start,
clean stop).

Decisions (within the plan, no new libraries or services):
- n8n **3.5.5** (the current `stable` when pulled). Facts that shaped `start.sh`:
  credentials cannot be imported before n8n's first start creates its encryption key;
  every import deactivates a workflow; `--activeState=fromJson` is refused outside queue
  mode; an **unpublished error workflow is not run**. So n8n starts first, then imports and
  publishes, at every start. The files in `n8n/` win over edits made only in the editor.
- The API writes the email words; n8n picks recipients, sends, and reports back. n8n can
  queue only escalations.
- The line simulator calls `POST /api/scenarios/{name}` (events that match the seeded
  data, so investigations are meaningful) and ships off, so `compose up` does not fill the
  review inbox. Turn it on in the editor (until the next restart).
- Fake recipients on `paintops.local`; all mail stays in Mailpit.
- The browser key fix keeps the scenario buttons working for anyone who can open the UI
  (as before), but the key, which also opens `/api/events` and the outbox, is no longer
  handed out.

## Phase 7 — v2 milestone: evaluation, docs, demo ✅

Tag `v2.0` is on the merge commit `76ef960` (pushed 2026-12-12, at the start of the 7A chat).

PR: branch `v2/07-polish` · no lab (none in the plan) · lesson `learn/07-evaluation.md`
(local only) · tag `v2.0` on `main` after the merge (commands in "Next phase: start here")

Built:
- **Evaluation over the real graph** (`evaluation/evaluate.py`, rewritten): each case gets a
  fresh SQLite file with the seeded plant plus any extra same-booth history, then its event
  runs through `build_graph()` (in-memory checkpointer) to its first stop: `human_review`,
  `record_observation` or `record_invalid`. Nothing is approved. `--mode demo|llm`
  (`llm` checks `LLM_BASE_URL` first), `--only` for single cases (writes nothing).
- **40 labelled cases** (`evaluation/test_cases.json`, replaces the 16 v1 cases for booths
  that are not in the seeded plant): P planted problems (15), T the same booths a day
  earlier (3), H healthy booths (12), R recurrence via extra history (6), I invalid events
  (4). Labels come from the seed's planted patterns and the routing policy. The first
  demo run disagreed on two labels; both were label errors, checked against the data
  (BOOTH-07's pressure ramp starts 36 h before the end; BOOTH-02 has a background orange
  peel).
- **Metrics**: route, severity band, specialist plan, expected SOP retrieved, all tools
  called / no tool called, planted signal found (confidence >= 0.5 and a label keyword),
  false alarm (>= 0.5 where nothing is planted), findings naming an id no tool or event
  contains, ticket draft complete, paused for review, tickets without approval, seconds
  per case. Each case also keeps every finding's hypothesis and tool arguments.
- **Reported separately**: `evaluation/results/demo.json` and `llm.json`; `evaluation/RESULTS.md`
  is rewritten from the files present, one column per mode. `last_results.json` removed.
- **Results** (2026-12-11): demo 100% on every rate. LLM (`Qwen2.5-3B-Instruct-AWQ`):
  route 100%, plan 100%, no failed findings, no tickets without approval, severity in band
  94%, planted signal found 93%, **false alarm 100%**, expected SOP retrieved 47%, all
  tools called 87% (the process agent called none in 11 of 36 runs), 0 ungrounded ids,
  8.4 s per case. A second run at temperature 0 differed by a few points.
- **README** rewritten where it described v1: intro, architecture (multi-agent graph),
  workflow and policy, a Control room UI section, data model (all tables), evaluation,
  demo mode wording, limitations, what comes next. `docs/architecture.mmd` redrawn (it
  still showed the v1 chain and Streamlit).
- **Demo script** `docs/DEMO.md`: a 10–12 minute walkthrough (fresh data, orange peel
  scenario on the live graph, revise and approve, Mailpit emails, the minor scenario, n8n
  webhook, the evaluation, optional real model) and the usual questions.

Tests: 66 passing (3 new in `tests/test_evaluation.py`: the cases file is well formed; five
cases through the real graph score perfectly in demo mode; the grounding check catches a
made-up batch id). Checked by hand: both evaluation modes end to end on vLLM; the demo
script on the Docker stack (orange peel scenario → live graph → revise → approve → one
ticket, "approval needed" and "ticket created" emails with the right recipients, webhook
202 then 200 for the same event, the real model through the API in about 25 s with the
Findings panel naming it). Found while doing it: on a volume with earlier runs, the
"minor" scenario counted 5 recurrences and went to review (the script now starts from
`docker compose down -v`; see known gaps).

Decisions (within the plan, no new libraries or services):
- The evaluation scores the graph's final state, not the API: same nodes, tools and
  database writes, without HTTP and asyncio in the way. SQLite per case for isolation;
  Postgres stays covered by the test suite.
- The demo column is reported but called a wiring check: its findings come from the same
  rules the labels were checked against. The LLM column is the one that measures something.
- No CI gate on evaluation scores yet (the plan puts the gate with Phases 8/14); pytest
  covers a five-case demo run.
- The false-alarm and SOP-query problems were measured and recorded, not fixed: fixing
  them changes the agents, which belongs to later phases (see known gaps).

## Phase 7A — Equipment specialist on Microsoft Agent Framework, over A2A ✅

Branch `v2/07a-a2a-equipment` · lab [`L7A`](learn/labs/07a-a2a-basics/README.md) (local
only) · lesson [`learn/07a-a2a-equipment.md`](learn/07a-a2a-equipment.md) (local only)

Built:
- Lab L7A: an a2a-sdk 1.x server (agent card, executor, task with text and data
  artifacts, a failed task) and a client that reads the card and sends messages. No
  framework, no PaintOps code.
- **`agents/equipment_maf/`** (new service, own image `paintops-equipment-agent`, 348 MB):
  an MAF `Agent` with the equipment specialist's system prompt and its two tools. The tools
  call two new read-only endpoints, `GET /api/booths/{id}/maintenance` and
  `GET /api/booths/{id}/defect-mix` (`app/api/plant.py`, behind `X-PaintOps-Key`), which
  return exactly what the local tools return. `as_of` reaches the tools as an MAF
  function-invocation kwarg (allowlisted in the executor), not as a model argument. Served
  with a2a-sdk Starlette routes; card at `/.well-known/agent-card.json`, `/health` for
  Compose. `ToolLogExecutor` subclasses `A2AExecutor` and overrides `handle_events` (the
  stock executor drops function calls and results) to send the tool log as JSON parts.
  Demo mode uses `ScriptedChatClient`, a real MAF chat client that asks for the tools in
  `equipment.demo_script()`'s order. Real model: `OpenAIChatCompletionClient` against
  vLLM. The function loop is capped like the local one (4 model turns, tools in order).
- **`app/graph/specialists/remote.py`**: builds the request (the local brief plus
  metadata), sends it with a 30 s hard timeout, checks the task completed, validates the
  log (allowed tools only, call/result pairs as `ToolCallRecord`, a call with no result
  counts as not run), runs `equipment.assess()`, and re-emits `tool_call` / `tool_result`
  stream events (`via: "a2a"`, no per-tool timing). Provider label `a2a:<provider>`.
- **Switch:** `EQUIPMENT_MODE=local|a2a` and `EQUIPMENT_A2A_URL` in `app/config.py`;
  `builder.py` registers the remote node as `equipment_agent`. `make_remote_specialist_node`
  shares the existing failure handling (`_failed` and `_finish_specialist`, split out of
  `make_specialist_node`).
- **Compose:** `equipment-agent` service (no published port); the API gets
  `EQUIPMENT_MODE=a2a` (default, overridable) and waits for the agent to be healthy.
- `RunManager`: a top-level custom event naming a `specialist` is filed under
  `<specialist>_agent`, so the remote steps land on the Equipment node in the UI. The UI
  labels them "(remote agent, A2A)" and "returned (via A2A)".
- `agents/equipment_maf/local_stack.py`: serves the agent and the data endpoints in this
  process (threads, real HTTP) for the tests and the evaluation's a2a mode.
- Evaluation: `EQUIPMENT_MODE=a2a python evaluation/evaluate.py --mode demo` runs with the
  remote agent; results record `equipment_mode`, and `RESULTS.md` names it in the column
  header. `results/demo-a2a.json` added. **All 40 cases score the same in both modes**
  (every metric except seconds: 0.63 s vs 0.68 s per case).
- README, `docs/architecture.mmd` and `.env.example` updated; CI installs
  `agents/equipment_maf/requirements.txt`.

Tests: 95 passing (66 before). The graph tests in `test_multi_agent.py` and
`test_graph_approval.py` run in both modes (fixture `equipment_mode`), except the three
that test local-subgraph internals (dispatch, model retry, round cap). New
`tests/test_a2a_equipment.py` (16): prompt and demo order match the local specialist; the
endpoints equal the local tools, need the key and refuse a bad date; the agent card is
served; the whole equipment finding is equal across modes; agent down → `failed` finding
and the run still decides; garbage HTTP reply → `failed`; slow agent → timeout `failed`;
six invalid tool logs refused; skipped tool → "Not checked"; a call without a result →
not run; live SSE steps under `equipment_agent`. Plus one evaluation test: four cases
score the same in both modes. Checked by hand: the Docker stack (scenario → equipment
finding `a2a:demo_scripted`, the four remote steps in the Equipment node panel); the MAF
agent against vLLM (Qwen2.5-3B) on three events, 7–20 s each, sensible calls and findings.
`npm run lint` and `npm run build` clean.

Risks checked first (from the plan):
- `agent-framework-a2a` is beta-only: pinned `1.0.0b261112`, with `agent-framework-core
  1.27.0`, `agent-framework-openai 1.18.2` and `a2a-sdk 1.4.1` (no conflicts with the
  API's dependencies).
- MAF's OpenAI-compatible client works against vLLM (tool calls through the hermes parser).
- a2a-sdk 1.x has protobuf types and plain Starlette routes; imports were taken from the
  installed sources.

Decisions (within the plan, no new libraries or services):
- The tool log travels as JSON text parts (`media_type: application/json`), not A2A `data`
  parts: those are protobuf Values, which turn every int into a float (`7` became `7.0`
  and changed the finding's wording).
- The remote node has a sync and an async half (`RunnableLambda`): async under `astream`
  (the API), `asyncio.run` under `invoke` (tests, evaluation).
- The data endpoint takes `hours` as a float, like the local tool, so results read the
  same in both modes.
- A separate API process can't follow the evaluation's per-case database, so the
  evaluation and tests run the agent and the data endpoints in-process
  (`local_a2a_stack`); Compose runs the real services.
- `a2a-sdk` is an API dependency (`pyproject.toml`, client only); the agent's packages are
  in its own `requirements.txt`, which the tests and CI also install.

## Phase 8 — Observability and continuous evaluation ✅

PR: [#20](https://github.com/Chinmoy-04/paintops/pull/20) · branch `v3/08-observability` · lab [`L8`](learn/labs/08-observability-basics/README.md)
(local only) · lesson [`learn/08-observability.md`](learn/08-observability.md) (local only)

Built:
- Lab L8: a toy shop traced by hand, then with OpenTelemetry, Prometheus metrics and JSON
  logs (`shop.py`, `shop_observed.py`). No PaintOps code.
- **Langfuse v4, self-hosted in Compose:** `langfuse-web` (:3000), `langfuse-worker`,
  `clickhouse`, `langfuse-redis`, `langfuse-minio`. Langfuse's tables live in schema
  `langfuse` of the PaintOps Postgres. First start creates the org, project, user
  (`admin@paintops.local` / `paintops-dev`) and keys (`pk-lf-paintops-dev` /
  `sk-lf-paintops-dev`), all development values.
- **Tracing** (`app/observability/tracing.py`, Langfuse SDK v5): the Langfuse LangChain
  callback on every graph run gives one trace per investigation (trace id = the
  investigation UUID without dashes, `ids.trace_id_for`), with spans per node, specialist
  subgraph node, tool and model call (generations with tokens and latency). Start and
  resume runs land in the same trace. Off unless both keys are set; a Langfuse outage
  costs log lines, never a run.
- **The A2A equipment agent joins the trace:** the API sends a W3C `traceparent` with the
  A2A request; the agent adopts it and exports MAF's own OpenTelemetry spans
  (`invoke_agent equipment`, its model and tool calls) to Langfuse over OTLP.
  `handler.run_inline = True` keeps the spans in the request's context;
  `OTEL_INSTRUMENTATION_A2A_SDK_ENABLED=false` stops a2a-sdk's own spans starting a
  second trace.
- **Metrics:** `/metrics` (`app/observability/metrics.py`, prometheus-client): runs and
  run duration, node duration (subgraph nodes named after their specialist), tool calls
  by outcome, model calls, latency and tokens, approval wait, runs in progress (the run
  queue), and investigations by status and severity (a collector reading the database).
  Histograms carry exemplars with the trace id (OpenMetrics format).
- **Prometheus** (host port **9190**: Windows reserves 9068–9167) with exemplar storage,
  and **Grafana** (:3001) with two provisioned dashboards, *Plant quality* and *Agent
  health*; an exemplar dot links to the Langfuse trace.
- **Logs:** JSON lines (`app/observability/logs.py`) with `investigation_id` and
  `trace_id` on every line written during a run (`bind_investigation`).
- **`/health` checks the database** (503 when Postgres is down).
- **UI:** an *Observability* page (`GET /api/observability`): latency, run, token and cost
  tiles, recent investigations each linked to its Langfuse trace, links to Grafana.
  The investigation page links its trace too.
- **Evaluation suite:** `evaluate.py --judge` adds the LLM judge (`evaluation/judge.py`,
  below); with the Langfuse keys set every case is traced (environment `evaluation`, one
  session per run) and its checks and judge scores are attached as Langfuse scores.
- **LLM judge ("computed claims"):** the model splits a finding into claims with 1–3 short
  quotes from the tool results each; code accepts a claim only if every quote is found
  (all its numbers and 75% of its words in the tool results), the quotes share a word with
  the claim, and every number in the claim is in the tool results or a difference, sum,
  ratio or percent change of the quoted numbers (within rounding; the same key's value in
  another tool result counts as an operand). Conclusions and advice ("no anomaly found",
  "follow the SOP checks") are left out of the score; shared words use light stemming.
  Results with the 3B model as judge: **demo 0.90, llm 0.65** mean groundedness (the
  first judge gave demo 0.27, llm 0.58: it rejected computed numbers like "humidity up
  20.16%" = 70.32 − 50.16). Demo by specialist: environment 1.0, process 0.88, equipment
  0.81; llm: 0.90, 0.54, 0.57. 33 of 87 demo findings ("no anomaly found") have only
  conclusions and get no score; the real model wrote no such finding (it always reports
  a cause, known gap). Judge errors: 2 (demo), 1 (llm), down from 10 and 12. Four test
  findings: grounded 1.0, invented 0.0, wrong number ("30 days") 0.0, half invented 0.33
  (the model split it into three claims).
- README and `.env.example` updated.

Tests: 131 passing (95 before). New `tests/test_observability.py`: trace id from
the investigation id, JSON log lines with both ids, node labels, token usage, a run is
measured and its exemplars name its trace, the approval wait, `/health` with the
database, tracing off without keys, trace URL and metadata, the remote agent adopts the
caller's trace, 21 judge check cases (rounded numbers, loose words, difference, percent
change, a negative number, the same key in another result, a missing operand, date parts,
an invented quote, too short, too long, no shared word, stemming), conclusions left out
of the score, the judge's reply parsing, and the observability endpoint.
Done-when checked by hand: one investigation followed UI → Langfuse trace → Grafana
exemplar → `docker compose logs api | grep <id>`. `npm run lint` and `npm run build` clean.

Decisions (within the plan):
- Langfuse v4 server with SDK v5 (OpenTelemetry-based). Its scores can't be read back
  through the v4 public API (known gap); they show in the UI.
- Langfuse shares the PaintOps Postgres (own schema) rather than a second database server.
- The judge is the model the agents use (`LLM_BASE_URL`, temperature 0), checked in code;
  a plain 0–1 score from the 3B model gave 1.0 to an invented finding.
- The judge shows the model the tool results without JSON double quotes (the model copied
  them into its reply and broke the JSON) and accepts a bare list of claims; a 4th quote
  is tolerated, the prompt asks for 1 to 3.
- Alerting is not in the Phase 8 plan, so the n8n error-workflow gap stays open (below).

## Phase 9 — Advanced RAG and a knowledge graph ✅

Branch `v3/09-advanced-rag` · lab `learn/labs/09-rag-basics/` · lesson
`learn/09-advanced-rag.md` (both local only)

Built:
- Lab L9: chunking, embeddings, cosine top-k, BM25 by hand, rank fusion and a
  cross-encoder on six bicycle workshop notes. No PaintOps code.
- **Corpus** (`data/sops/`): 41 synthetic documents: 25 procedures (SOP-PAINT-001…025), 8
  troubleshooting guides (TSG) and 8 past incident reports (INC), each with front matter
  (`defects`, `booth_types`; incidents also `booths`, `batches`, `materials`).
- **Retrieval pipeline** (`app/rag/`): `corpus.py` (front matter; each `##` section is a
  parent; child chunks of at most 200 characters), `bm25.py` (BM25 written out, stop words,
  plural folding, ids split and kept whole), `index.py` (LlamaIndex + Chroma, metadata
  flags per chunk, embedding model loaded once), `query.py` (rewrite from the event's
  defect words and telemetry hints), `rerank.py` (`cross-encoder/ms-marco-MiniLM-L6-v2`,
  loaded once), `pipeline.py` (`RetrievalConfig` with a switch per technique; filter → BM25
  + vectors → reciprocal rank fusion → rerank the top 12 → one result per document → the
  chunk as `quote`, its parent section as `text`; a trace of every stage).
  `search_sops` keeps its signature.
- **Citation check** (`citations.py`): `synthesise` keeps a cited document only if it
  exists, contains its quote and addresses the event's defect; one per document. Removals,
  and document ids named in findings that do not exist, are stored as `citation_flags` on
  the analysis and listed in the evidence.
- **Knowledge graph** (`graph.py`, tables `kg_entities` / `kg_relations`, rebuilt at the end
  of every seed): booths, lines, equipment, batches, materials, defects, documents.
  `graph_lookup` walks up to 3 hops to the linked documents (defect matches first, at most
  6) and retrieves each one's passage for the event's defect (GraphRAG).
- **Process specialist:** its `search_sops` tool is event-aware (`search_sops_for_event`:
  the event's defect, booth type and telemetry decide what is searched) and it has a new
  `graph_lookup` tool.
- **API** (`app/api/rag.py`): `GET /api/rag/search` (the whole trace, with the citation
  check's verdicts), `GET /api/kg/entities`, `GET /api/kg/entities/{id}` (neighbourhood and
  linked documents).
- **UI:** *Retrieval* (`web/src/pages/Retrieval.tsx`): query, defect and booth; rewritten
  query, BM25, vectors, fused, reranked and cited columns; one toggle per technique; each
  investigation links to its own search. *Knowledge graph* (`KnowledgeGraph.tsx`): entity
  search by kind, the neighbourhood at 1 or 2 hops, click a node to move to it, linked
  documents with their paths.
- **Evaluation:** `evaluation/retrieval.py` + `retrieval_cases.json` (21 questions, 12
  agent-style queries, 8 multi-hop cases) write `evaluation/RETRIEVAL.md` and
  `results/retrieval/ablation.json`. `evaluate.py` reports citations removed and missing
  documents named.
- **Compose:** `init` caches both models; the API runs with `HF_HUB_OFFLINE=1`.

Measured (`evaluation/RETRIEVAL.md`, re-run in the finishing chat with the same numbers):

| | Recall@5 | MRR | MRR, agent queries | Context recall |
|---|---|---|---|---|
| Vectors on the raw query (Phases 1–8) | 60% | 0.61 | 0.08 | 65% |
| Full pipeline | 92% | 0.95 | 1.00 | 90% |

Multi-hop (8 cases): `graph_lookup` recall 100% (precision 94%), plain retrieval 62.5%.
Graph evaluation (40 cases, `evaluation/RESULTS.md`, all three runs with the judge,
2026-12-19):
- **Demo, local and A2A:** 100% on every rate, identical in both modes (judge 0.91, no
  citation removed, no missing document named); only the seconds differ (0.6 vs 1.3 s per
  case).
- **LLM (Qwen2.5-3B-AWQ):** expected SOP retrieved **86%** (Phase 7: 47%; the expected
  labels were relabelled for the grown corpus, so this is not an exact like-for-like
  comparison), all tools called 94% (was 87%), specialists that called no tool 5 (was 11 of
  36 process runs), route and plan 100%, no failed findings, no tickets without approval,
  0 citations removed, 0 missing documents named, 0 ungrounded ids. Worse than the Phase 8
  run: severity in band 86% (was 94%), planted signal found 85% (was 93%), judge
  groundedness 0.57 (was 0.65; 27 findings below 0.5). False alarm still 100%. 8.0 s per
  case. Phase 7 saw a few points between two runs of the same code; these drops are
  larger and were not investigated here (known gap).

Tests: 145 passing (131 before; `tests/test_rag.py` rewritten). `npm run lint` and
`npm run build` clean. Checked in the browser on the rebuilt Docker stack: the retrieval
inspector (BOOTH-05, every technique on and then only vectors), the graph explorer
(BOOTH-05 at 1 and 2 hops, clicking a batch node re-centres on it, linked documents with
paths), no console errors. The API logs no Hugging Face Hub request at start.

Decisions (within the plan, no new libraries or services):
- BM25 is written by hand (no new library). The cross-encoder comes from
  `sentence-transformers`, already a dependency.
- Query rewriting is deterministic (defect words + telemetry hints), not a model call.
  Booth words were taken out of the rewrite: the booth type is a filter, and as words they
  made the reranker pick weak "Applicable station" passages (checked again: clearcoat +
  orange peel quotes SOP-PAINT-002's "Clearcoat booths (`BOOTH-03`…" line).
- Defect guides and incidents are tagged `booth_types: all`; only 5 coat-specific process
  documents keep a coat tag. A narrow tag made the booth filter drop relevant documents.
- Child chunks are 200 characters so parent expansion adds context (context recall 80% →
  90%).
- The expected SOP labels in `evaluation/test_cases.json` were relabelled for the grown
  corpus.
- Knowledge-graph relations: `on_line`, `has`, `used_in`, `of_material`, `addressed_by`,
  `involved`, `showed`. Graph walks stop at documents and do not pass through defect
  nodes (otherwise BOOTH-05 links to 10 documents instead of 4: every SOP for a defect a
  linked incident showed). Past incidents are evidence and citations, not signals: they do
  not change a finding's confidence.
- Root cause of the old "API contacts the Hugging Face Hub" gap: LlamaIndex cached the
  embedding model in `~/.cache/llama_index`, outside the Docker volume. It now uses the
  Hugging Face cache.
- n8n error-email throttling: you assigned it to Phase 14 (recorded in `MASTER_PLAN.md`).

## Phase 10 — Agent memory, self-critique, dynamic planning ✅

Branch `v3/10-agent-memory` · lab `learn/labs/10-agent-memory-basics/` · lesson
`learn/10-agent-memory.md` (both local only)

Built:
- Lab L10: a rule-based toy chatbot (no LLM) with an `InMemorySaver` (one thread) and an
  `InMemoryStore` with an embedding index (every thread, per user), then a fork from an
  old checkpoint. No PaintOps code.
- **Long-term memory** (`app/memory/`): `store.py` opens an `AsyncPostgresStore` (Postgres
  + pgvector, same database) or an `InMemoryStore` (SQLite runs, tests); both embed the
  item's `text` with the Phase 9 embedding model (`embed_model`, no second copy).
  `cases.py`: one *case* per finished investigation (`("paintops", "cases")`: event,
  cause, severity, route, outcome, reviewer, comment, revision notes, ticket) and one
  *known issue* per booth and defect (`("paintops", "known_issues", booth)`, read by key).
  `notify` and `record_observation` write them; forks write nothing.
- **Graph** (`app/graph/builder.py`): `recall_memory` (after `triage`) and `critique`
  (between `synthesise` and `route_decision`); the critic's send-back is a conditional
  edge with one `Send` per specialist. The graph is compiled with the store.
- **Dynamic supervisor** (`app/graph/supervisor.py`): the fixed map plus rules (add
  `history` at recurrence ≥ 2 or when memory has related cases; a second round of the
  non-process specialists when the reviewer rejected or revised the last case of this
  defect at this booth) plus, with a real model, the model's `{"add", "second_round",
  "reason"}` (validated; unknown names dropped; a failure leaves the rules' plan).
  Nothing is removed. The plan and its reasons are stored in the state and the audit log.
- **History specialist** (`app/graph/specialists/history.py`, same `SpecialistSpec`
  pattern): `get_recurrence_pattern` (the defect per booth, other booths of the line, and
  per shift A/B/C at this booth; `plant_context.recurrence_pattern`) and
  `recall_similar_cases` (the store, through `get_store()` inside the subgraph). Not in
  the fixed map; the supervisor adds it.
- **Critic** (`app/graph/critic.py`, `nodes.critique`): sends a failed or tool-skipping
  specialist back once (with notes that go into its brief); lowers a finding to the
  rule-based reading (`assess()`) of its own tool results when its confidence is more
  than 0.15 above it and that reading found no signal; caps at 0.4 a finding that names a
  document that does not exist; with a real model, lists the model critic's flags and caps
  a flagged finding only when the rule-based reading agrees. The severity after the critic
  is capped at the severity before its first pass. After a send-back, `latest_findings`
  keeps the newer finding unless it is worse (failed, or no tool where the earlier one
  called tools).
- **Time travel** (`app/services/time_travel.py`): `POST /api/investigations/{id}/fork`
  copies a checkpoint's state plus edits (event fields, `recurrence_count`,
  `specialists_planned`) into a new thread with `aupdate_state(..., as_node=<parent's
  next node>)` and runs it as a new investigation (`parent_investigation_id`,
  `forked_from_checkpoint`, `fork_edits_json`). A fork cannot be approved (409), writes no
  memory, and is not counted in lists, stats, booths or metrics. `GET .../history?summary=true`
  is the light checkpoint list; `GET .../agent` returns memory, plan and critique.
- **Human edits:** `DecisionRequest.ticket_draft` (title, description, priority, ticket
  type), only with `approved` (422 otherwise). `human_review` validates the merged draft,
  records `draft_edited` (or `draft_edit_invalid` and keeps the draft), and the ticket is
  created from the edited draft.
- **Memory API:** `GET /api/memory/cases?q=` and `GET /api/memory/known-issues/{booth}`.
- **UI:** Investigation page tabs *Agents* (recalled cases and known issues, the plan with
  what was added and why, the critic's issues, send-back and lowered confidences) and
  *Time travel* (pick a checkpoint, edit defect type / model confidence / humidity /
  recurrence, fork); a *Compare* page (`#/compare/<original>/<fork>`) with the differing
  rows marked; the review panel edits the draft ("Approve as edited"); findings show the
  critic's note; the graph shows *Recall memory*, *History* and *Critic*.
- **Evaluation:** scores the findings after the critic; new rows: false alarm before the
  critic, specialists added, second rounds planned, send-backs, findings lowered. The plan
  is correct when every expected specialist ran (the supervisor may add). The history
  specialist is not scored for signals or false alarms (the cases do not label
  cross-booth patterns).
- **Compose and CI:** `pgvector/pgvector:pg17` instead of `postgres:17-alpine`.

Measured (`evaluation/RESULTS.md`, 40 cases, all with the judge, 2026-12-19):
- **Demo, local and A2A:** 100% on every rate, identical in both modes (judge 0.89; the
  history findings are judged too), no send-back (the scripted specialists call all their
  tools), history added in 10 cases; 0.6 vs 0.9 s per case.
- **LLM (Qwen2.5-3B-AWQ), after the fixes below:**

| | Phase 9 | Phase 10, first run | Phase 10, final |
|---|---|---|---|
| False alarm (signal where none planted) | 100% | 6% | **0%** (98% before the critic) |
| Planted signal found | 85% | 48% | **85%** |
| Severity in band | 86% | 94% | **94%** |
| Expected SOP retrieved | 86% | 67% | **86%** |
| All tools called / runs with no tool | 94% / 5 | 79% / 26 | **90% / 12** (5 process, 7 history) |
| Judge groundedness (mean) | 0.574 | 0.576 | **0.588** |
| Seconds per case (mean / max) | 8.0 / 24 | 19.6 / 190 | **20.0 / 191** |

  Route and plan 100%, no failed findings, no ticket without approval, 0 citations
  removed. The supervisor added 39 specialists (history 36, environment 3) and asked for a
  second round in 16 cases; the critic sent back 34 of 36 cases and lowered 86 findings.
  The cost is time: about 2.5 times longer per case (the extra specialist, the send-back
  round, two more model calls).
- **What the first run showed, and the fixes:** the 3B model critic flagged real findings
  too, and its 0.4 cap removed 8 of the planted signals; a send-back round could replace a
  good finding (with tool calls) with one that called no tool; a finding with no tool call
  skipped the support check. Fixed: the model critic's flag lowers only when the
  rule-based reading agrees (`model_note` otherwise), a worse second-round finding does
  not replace the first, and a finding with no tool call is checked against the reading
  of no results.

Tests: 162 passing, 1 skipped on SQLite (the pgvector test, which passes against
Postgres). New: `tests/test_memory.py` (memory written and recalled, monitored outcome,
second round and send-back, failed specialist sent back once, unsupported claim lowered,
no-tool finding lowered, model flag alone does not lower, worse second round kept out,
severity cap, supervisor adds never removes, forks write no memory, draft edit and invalid
edit, pgvector search) and `tests/test_time_travel.py` (fork before the plan with an
edited event, fork at the review cannot be approved, bad fork requests, decision with draft
edits, memory endpoints). `npm run lint` and `npm run build` clean. Checked in the browser on
the rebuilt Docker stack (A2A mode, Postgres + pgvector): a rejected BOOTH-03 case recalled
by the next run (similarity 0.72) with its reviewer comment; history added; second round and
critic send-back (Critic ×2 on the graph); a fork from "before Plan" with `color_mismatch`
compared side by side (equipment did not run, history found no pattern); the draft edited and
approved as edited (ticket with the new title); no console errors.

Decisions:
- pgvector image (your decision, recorded in `MASTER_PLAN.md`); the old `pgdata` volume
  was deleted once (your approval).
- The critic is a node with rule checks plus one model call, not a `SpecialistSpec`
  agent: it needs no tools, and its rule checks reuse each specialist's `assess()`.
- Monitored outcomes also write a memory (from `record_observation`): they are past
  investigations too, and known issues count them.
- The severity cap applies across the send-back round as well (new evidence cannot
  escalate either), the conservative reading of "never raise severity".
- A fork is a new investigation that shares the event (the unique constraint on
  `investigations.event_id` is gone; the original is the one with no parent). Forks are
  what-if runs: no decision, no memory, not counted.
- Fork edits are limited to the event, the recurrence count and the planned specialists.

## Phase 11 — Vision defect model ✅

Branch `v3/11-vision` · lab `learn/labs/11-pytorch-basics/` · lesson `learn/11-vision.md`
(both local only)

Built:
- Lab L11: tensors and autograd by hand, a toy "lines" image dataset with a train/validation
  split, a tiny CNN and the four-step loop, overfitting seen (30 images: train 1.00, val
  0.50), the same code on the GPU (slower than the CPU for a 2,019-weight model). No
  PaintOps code.
- **Data** (`vision/generate.py`, numpy + Pillow only): synthetic painted panels (base
  colour, lighting gradient, highlight band, sensor noise, metallic flake on 30%) with
  orange peel, runs/sags, dust, uneven coverage (blotches or spray stripes), fisheye
  craters, colour mismatch (a panel gap with a colour shift; the gap also appears on a
  third of clean panels) or nothing. One seed per image, a severity (visibility) per
  defect, splits that never share a seed. 600 / 150 / 150 per class, 160 px, written to
  `data/vision/` (git-ignored, regenerated in about a minute) with `manifest.csv`.
- **Training** (`vision/train.py`, own venv `.venv-vision` with `torch 2.14.1+cu130`,
  `vision/requirements-train.txt`): ImageNet MobileNetV3-Small features + average pool +
  linear, all weights trained, AdamW + one-cycle, mixed precision, best validation epoch
  kept; temperature scaling fitted on validation; test split measured once; a check that
  the exported class maps equal autograd Grad-CAM; ONNX export (dynamic batch) and a check
  against ONNX Runtime. Writes `vision/model/` (committed: `defect_classifier.onnx` 4.0 MB,
  `model.json`) and `vision/REPORT.md`.
- **Serving** (`vision/service.py`, `vision/Dockerfile`, Compose service `vision` on :8002):
  FastAPI + ONNX Runtime on the CPU, no PyTorch (image 478 MB). `POST /classify`
  (base64 PNG/JPEG or data URL, 5 MB / 4096 px limits) returns type, confidence, all
  probabilities, the model version and the Grad-CAM heatmap as an RGBA PNG of the input's
  size; `GET /sample` (synthetic image, seeds below every split); `GET /health`.
- **Integration:** `InspectionEventCreate` takes `defect_type` + `model_confidence` *or*
  `image` (validated: one of them is required). `accept_event` checks the image (PNG/JPEG
  magic bytes, 422 otherwise), stores it in the new table `event_images` and puts only its
  `image_id` in the run state. The event row is stored as `unclassified` until classified.
  New nodes: `classify_defect` (after `intake`, before its validation result is used:
  `classify_route` replaces `validation_route`), `label_image` (interrupt: the human
  labelling queue) and `record_no_defect` (status `no_defect`). Confidence ≥
  `VISION_CONFIDENCE_THRESHOLD` (0.9) uses the model's label; below it, or when the vision
  service fails, the run waits for a person (status `awaiting_label`); a person's label
  counts as confidence 1.0; a label sent with the image wins over the model. The run
  manager names the paused node from the interrupt type. Forks keep the original's
  `image_id` (editing it is refused) and do not write the shared image or event rows; a
  fork at `label_image` starts as `awaiting_label`. `unclassified` / `no_defect` are left
  out of the booth defect mix the equipment specialist reads. `/api/stats` has
  `awaiting_label`.
- **API** (`app/api/vision.py`): `GET /api/images` (gallery; `?status=needs_label` is the
  queue), `GET /api/images/{id}/image` and `/heatmap`, `POST /api/investigations/{id}/label`
  (409 unless waiting for a label, 422 for an unknown label). The investigation detail has
  `image`.
- **UI** (`web/src/components/vision/`): control room *Panel images* section (upload with
  booth choice through the key proxy, `/api/events` now proxied by nginx with an 8 MB body
  limit and by Vite; gallery with All / Needs label, heatmap overlays, inline labelling);
  a *Need a label* stat; investigation *Image* tab (heatmap over the image, toggle,
  probabilities, the label form when waiting; opened automatically then); graph labels for
  the three new nodes; statuses *Needs label* and *No defect*.
- **n8n:** the line simulator picks image or scenario at random; the image branch gets
  `GET http://vision:8002/sample` and posts an image event for a random booth.
- **CI:** installs `vision/requirements.txt` for the tests; the compose job builds the
  vision image with the others.

Measured (`vision/REPORT.md`, test split, 1,050 images, 2026-12-19):
- Training 68 s on the RTX 5060 (vLLM stopped: GPU memory 7,066 → 1,934 MiB), best
  validation accuracy 0.984 at epoch 11. **Test accuracy 0.985**; every error is between
  a defect and no_defect (8 colour mismatches, 3 dust, 1 uneven coverage called clean; 4
  clean panels called colour mismatch).
- Calibration: T = 1.343; test ECE 0.011 → 0.006. At confidence ≥ 0.9: 99.3% right on
  97.4% of images; below: 18 of 27 right (hence the 0.9 threshold).
- Grad-CAM check: max difference 3e-7. ONNX Runtime: same prediction on 100% of the test
  split (max probability gap 0.0035).
- `/classify` in the container on the CPU: 62 ms median, 90 ms p95 (30 calls).

Tests: 178 passing, 1 skipped on SQLite. New: `tests/test_vision.py` (generator classes
match the app, determinism, disjoint split seeds; the committed model on held-out images,
heatmap size for a resized JPEG, bad input, `/sample`; image event classified and
investigated with image and heatmap served and no base64 in the steps; clean panel ends
`no_defect`; low confidence → queue, decision refused, bad label refused, label continues
the run, second label refused; label `no_defect`; vision service down → queue with the
error; event label wins; event with neither label nor valid image refused and nothing
stored; fork keeps the image and editing it is refused). `tests/test_api.py` node order
updated. `npm run lint` and `npm run build` clean. Checked on the rebuilt Docker stack:
the n8n simulator's image branch (orange peel at BOOTH-09 classified at 0.999, then
review); in the browser, an uploaded fisheye image classified and investigated with the
heatmap on the craters, an unsure clean panel (no_defect 62%) waiting in the queue,
labelled in the Image tab and ended as *No defect*, the gallery with heatmaps; with the
vision container stopped an image event went to the queue with the error.
Evaluation (`python evaluation/evaluate.py --mode demo`, no judge: vLLM was stopped for
training): 40 cases, every rate 100% as in Phase 10 (route, severity, plan, SOP, signals,
tools), false alarm 0%, history added in 10 cases, no send-back. The cases carry labels,
so they do not exercise the vision path; the committed result files (with the judge) were
kept. The real-model run was not repeated: nothing in this phase changes what the
specialists see for a labelled event.

Decisions:
- Training runs in its own venv (`.venv-vision`, CUDA build) on the host GPU, not in a
  container: the app venv, the API image and CI stay CPU-only, and the 8 GB card is
  shared with vLLM. The trained ONNX model (4 MB) is committed so the stack and the tests
  need no training.
- Grad-CAM as part of the ONNX graph: the head is average pool + linear, for which
  Grad-CAM equals the class activation map (checked against autograd), so the CPU service
  needs no gradients.
- No database reset: image-only events are stored as `unclassified` (the column is NOT
  NULL) and the images in a new table, so `create_all` adds it to an existing database.
- Classification and the labelling pause are two nodes, so resuming does not call the
  vision service again. A person's label counts as confidence 1.0.
- `no_defect` ends the run (`record_no_defect`) instead of being investigated.
- The vision service takes JSON base64, not multipart, the same form events carry.
- The n8n simulator sends images half the time (it still starts scenarios otherwise).

## Phase 12 — Fine-tuning the local LLM ✅

Branch `v3/12-finetune` · lab `learn/labs/12-finetune-basics/` · lesson `learn/12-finetune.md`
(both local only)

Built:
- Lab L12: LoRA by hand on one linear layer (equal to the base at init, 3.1% of the
  weights, merge gives the same output), chat-template tokenisation with a label mask
  (prefix-stable check), a tiny QLoRA run (held-out exact match 0% → 92%). No PaintOps code.
- **Dataset** (`finetune/collect.py`, `finetune/build_dataset.py`, `finetune/data/`,
  `finetune/DATA_CARD.md`): 550 synthetic events sent through `/api/events` in demo mode
  into a separate database `paintops_ft` (410 monitored, 140 approved by the reviewer
  "dataset-collector (scripted)"; 150 of them are `--process-events` at BOOTH-05, timed to
  the seeded batches); the builder
  reads them back through the API and rebuilds, per specialist finding, the conversation
  (system prompt, `_brief`, each tool call and its stored result, `FINDING_REQUEST`, the
  finding as JSON). Targets are the demo-mode (rule-based) findings. Split by investigation
  by hash (train 1,490 / val 174 / test 180 examples); nothing near an evaluation case;
  memory lines left out of half the briefs by hash (929 keep them). Skipped:
  failed findings, findings the critic sent back, tools not called.
- **Training** (`finetune/train.py`, `finetune/Dockerfile`, `finetune/requirements.txt`,
  Compose service `finetune`, profile `finetune`): python 3.12 + torch 2.14.1 cu130 +
  transformers 5.27.1 + peft 0.22.0 + bitsandbytes 0.51.0. Qwen2.5-3B-Instruct in NF4,
  LoRA r=16 / alpha 32 on all linear layers (29.9 M trainable, 0.96%), loss on assistant
  tokens only (the vocabulary head runs on labelled positions only), gradient
  checkpointing, `--probe N` memory check, `--min-positive 0.3` (repeats a specialist's
  examples that name a cause, up to 4x, in the training split only). Writes
  `finetune/output/<run>/` (git-ignored).
- **Environment tool** (`app/graph/specialists/environment.py`): `compare_telemetry`
  returns the last hour's mean, baseline mean and delta per metric; the rule (`assess`)
  copies its numbers, and demo mode calls it third.
- **Supervisor and critic on the base model** (`get_chat_model(base=True)`): the selected
  model runs the specialists only.
- **Serving:** the `vllm` service starts through `sh -c` and adds `--enable-lora
  --max-lora-rank=16 --lora-modules paintops-ft=…` when
  `finetune/output/${VLLM_LORA_RUN:-paintops-ft}/adapter/adapter_config.json` exists
  (mounted read-only at `/adapters`). The adapter is served on the AWQ base; no merge.
- **Model per run** (`app/services/llm.py`, `run_manager.py`, `graph/state.py`): a
  `ContextVar` model (`use_model`) over a process default (`set_default_model`), falling
  back to `LLM_MODEL`; a new run is pinned to the default and stores `llm_model` in the
  state, so a resume keeps it. Demo mode ignores it.
- **API:** `GET /api/models` (demo mode, default, models vLLM serves, reachable),
  `POST /api/models/default` (409 for demo mode, vLLM down or an unknown model); fork takes
  `model` (checked the same way); `/agent` returns `llm_model`; the investigation list takes
  `?limit=` (1–2000, default 50).
- **UI:** a model switch in the sidebar footer ("Scripted (demo mode)" in demo mode); the
  *Time travel* tab has an A/B section that forks from the earliest checkpoint before the
  specialists on the other model and opens the compare page; Compare shows a Model row and
  the tools each specialist called.
- **Scoring:** `finetune/heldout.py` (test split, temperature 0: first-turn tool call and
  validity, tool coverage, finding validity, confidence error, false alarm, missed signal
  with and without memory, numbers grounded, latency) writes `finetune/HELDOUT.md`;
  `evaluation/evaluate.py --model <name>` runs the Phase 8 suite on that model (the judge
  stays `LLM_MODEL`), writes `results/llm-<name>.json` and tags Langfuse traces
  `model:<name>`.

Measured, third adapter (2026-12-21; the shipped `paintops-ft`):
- Training: 2 epochs on 1,649 examples, 2 h 29 min, peak 3.99 GB, validation loss
  0.957 → 0.0014.
- Held-out (180 examples), base AWQ vs fine-tuned: first turn calls a valid tool 30% →
  100%; confidence error 0.37 → 0.06; false alarm 100% → 13%; missed signal 0% → 0%;
  numbers grounded 95% → 93% (environment 60% → 100% vs the second adapter; history 100% →
  77%); 6.0 → 3.3 s.
- Phase 8 suite (36 valid cases, judge = base), base (rerun with the compare tool) vs
  fine-tuned: all tools called 94% → 100% (no-tool runs 3 → 0); signal found 93% → 96%;
  false alarm before the critic 100% → 7%, after 1% → 1%; severity in band 100% → 97%; SOP
  hit 92% → 100%; judge groundedness 0.64 → 0.84 (33 fine-tuned findings make no factual
  claim and are left out of the mean; demo mode 27); send-backs 36 → 36 (the base critic);
  15.3 → 11.2 s per case. Demo mode rerun (environment calls three tools): signal 100%,
  judge 0.88.

Measured, second adapter (2026-12-20; kept as `finetune/output/paintops-ft-v2/`):
- Probe at 6,144 tokens: peak 4.79 GB allocated, 0.77 GB left: the 3B model fits, no 1.5B
  fallback. Training: 2 epochs, 1 h 31 min, peak 3.96 GB, validation loss 1.027 → 0.0041.
- Held-out (148 examples), base AWQ vs fine-tuned: first turn calls a valid tool 28% →
  100%; confidence error 0.39 → 0.13; false alarm 100% → 31%; missed signal 0% → 7% (3%
  with memory lines, 11% without); numbers grounded 94% → 93%; 8.1 → 2.9 s.
- Phase 8 suite (36 valid cases, judge = base), base vs fine-tuned: all tools called 92%
  → 100% (no-tool runs 4 → 0); signal found 89% → 67%; false alarm before the critic 100%
  → 43%, after 1% → 4%; send-backs 36 → 6; severity in band 94% → 97%; SOP hit 89% →
  100%; judge groundedness 0.60 → 0.56; 16.8 → 7.4 s per case (max 65 → 22 s).
- First adapter (every brief with memory lines, kept as `finetune/output/paintops-ft-v1/`):
  signal found **0%**, judge 0.84, false alarm 1%. On held-out briefs with a signal it kept
  23 of 24 with the memory lines and 9 of 24 without: it copied the recalled latest cause
  instead of reading the tools. Fixed by the memory dropout above; no label changed.
- Real-model UI (vLLM + `DEMO_MODE=false`, rebuilt images): the switch lists both models;
  a `booth03_orange_peel` run on the base, then *Run A/B and compare*: the fork ran on
  `paintops-ft`, both paused for review, and the compare page marked Model, Environment,
  History, Process (base: History and Process called no tool and the critic lowered them;
  fine-tuned: every tool called), Critic and Route. `POST /api/models/default`: switch and
  back worked, unknown model 409; with `VLLM_LORA_RUN=none` vLLM listed only the base and
  `paintops-ft` got 409.

Tests: 189 passing, 1 skipped on SQLite. New: `tests/test_finetune.py` (default and pinned
model; demo mode ignores the switch; the pinned model reaches sync nodes and parallel
`Send` branches; the run manager pins and stores the model; models API in demo mode and
with stubbed vLLM models; fork with a model refused in demo mode; a dataset example's
structure and grounded environment numbers; held-out number grounding and summary; the
compare tool gives the rule's assessment; repetition and process events; `base=True`
ignores the pinned model). `npm run lint` and `npm run build`
clean.

Decisions:
- Targets are the demo-mode findings (your choice): grounded by construction, so the model
  learns tool habits and calibration from the rules, not new reasoning.
- Approvals by a scripted reviewer through the decision endpoint (your choice); the data
  card says so.
- Memory lines dropped from half the briefs after the first adapter learnt to copy them.
- After the second adapter (you agreed, 2026-12-21): the compare tool, process events plus
  repetition, and the supervisor and critic on the base model. The `paintops_ft` database
  was used so the collector's 550 runs stay out of the main one.
- The `demo-a2a` column of `evaluation/RESULTS.md` was not rerun (2026-12-19, before the
  compare tool); only its environment tool count differs.
- `?limit=` on the investigation list (the builder needs every investigation).
- The model switch is `POST`, not `PUT`: the API's CORS allows GET and POST only.
- The adapter (120 MB) and training output are not committed; the dataset (2.2 MB) is.
- vLLM's LoRA flags are added by a shell entrypoint, so a clone without an adapter still
  starts.

## Phase 13 — Kubernetes ✅

Branch `v3/13-kubernetes` · lab `learn/labs/13-kubernetes-basics/` · lesson
`learn/13-kubernetes.md` (both local only)

Built:
- Lab L13: a kind cluster, a Pod, ConfigMap + Secret (the program itself in the
  ConfigMap, no image to build), a Deployment with probes and limits, a NodePort Service,
  rolling update and rollback, self-healing, Traefik and an Ingress, the same app as a small
  Helm chart (install, upgrade, history, rollback). No PaintOps code.
- **Tools:** `kind` 0.33.0 and `helm` 4.3.3 from their GitHub releases (SHA-256 checked)
  in `~/bin`; `kubectl` 1.36 from Docker Desktop. The kind node runs Kubernetes 1.37.
- **Job queue and workers** (`app/services/job_queue.py`, `app/worker.py`, table
  `run_jobs`): with `RUN_EXECUTOR=queue` the `RunManager` inserts a job instead of
  starting a task. `python -m app.worker` takes the oldest job with `SELECT ... FOR UPDATE
  SKIP LOCKED` (up to `WORKER_CONCURRENCY` = 2 at a time) and runs it with an inline
  `RunManager`, so steps, metrics, traces and audit are unchanged. Every API Pod follows
  `investigation_steps` (re-reading 200 ids behind the newest, as ids can commit out of
  order) and publishes to its SSE subscribers. `is_active` also asks the jobs table, so a
  stream opened on another API Pod right after the POST does not end early, and a
  double-click on Approve on two Pods queues one resume. On SIGTERM a worker takes nothing
  new, waits `WORKER_DRAIN_SECONDS` (25), then puts unfinished jobs back as mode
  `continue` (input None: the next worker continues the thread from its last checkpoint,
  the way a fork does). The worker serves `/metrics` on 9101. Default stays
  `RUN_EXECUTOR=inline` (Compose, tests): nothing changes there.
- **The model switch is shared** (table `app_settings`, key `default_model`), so every API
  Pod and a restarted API see it. In queue mode the API pins `llm_model` into the job's
  initial state, so the worker never uses its own default.
- **Raw manifests** (`deploy/k8s/`, applied in order): namespace, ConfigMap, Secret,
  Postgres StatefulSet + headless Service, index PVC + `init` Job (writes `.init-done`;
  API and workers wait for it in an init container), API (2 replicas, readiness `/health`,
  liveness TCP, startup probe), worker (2 replicas, liveness on `/metrics`, grace 35 s),
  vision, equipment agent, web, Ingress. Requests and limits on every container.
  `enableServiceLinks: false` everywhere.
- **Helm chart** (`deploy/helm/paintops/`): the same core plus n8n (workflows from two
  ConfigMaps), Mailpit, Langfuse (web, worker, ClickHouse and MinIO as StatefulSets, Redis),
  Prometheus and Grafana. `init-r<revision>` Job per release revision (a Job's template is
  immutable). Config checksums roll the Pods when settings change. HPA on the API (2–5
  Pods, 70% CPU, 60 s scale-down window). Ingress hosts `paintops`, `langfuse`, `grafana`,
  `prometheus`, `n8n`, `mailpit` `.localhost:8090`.
- **Cluster add-ons** (`deploy/kind/`): one-node kind config mapping NodePort 30080 to
  `localhost:8090`; Traefik 43.3.1 (Traefik 3.8.2) as the Ingress controller; metrics-server
  3.14.0 (`--kubelet-insecure-tls`) for the HPA.
- **Monitoring in the cluster:** Prometheus discovers Pods through the Kubernetes API
  (ServiceAccount + ClusterRole), one target per API and worker Pod (job = component, label
  `pod`); the plant gauges come once through the `api` Service (`paintops-plant`) and are
  dropped from the per-Pod job, so the Compose dashboards' `sum()` stays right; container
  CPU, memory and throttling from each kubelet's cAdvisor. New Grafana dashboard
  *PaintOps — Kubernetes* (Pods scraped, CPU and memory by Pod, runs per worker,
  throttling), the home page in the cluster.
- `deploy/README.md`: steps, URLs, the exercises, things to know. README: a Kubernetes
  section; the limitation about in-process runs updated.

Verified (kind, Docker Desktop, 2026-12-21):
- Raw manifests: all Pods ready; `booth03_orange_peel` through the Ingress (nginx path for
  the scenario): queued on one API Pod, run by a worker (7.5 s), streamed in full from
  **both** API Pods (59 events each, `end` included, after the `is_active` fix; before it, the other Pod
  ended its stream at once); approval through the Ingress created a ticket.
- Helm: `helm install`, 48 objects, every Pod ready; all six hosts answer; Prometheus
  targets up (2 API Pods, 2 workers, plant, cAdvisor); `sum(paintops_investigations)` = 21
  = rows in the database; Langfuse v4 has the worker's spans (`/api/public/v2/observations`
  for the run's trace id); after approval n8n sent both emails to Mailpit ("Approval
  needed", "Ticket created"); the control room in the browser ran a scenario live through
  the Ingress (58 steps); the Kubernetes dashboard showed the Pods' CPU and memory.
- HPA: 8 parallel request loops from a Pod in the cluster: CPU 414% of request, 2 → 3 → 5
  API Pods within a minute; after the load, back to 2.
- Rolling update and rollback: `--set images.api=paintops-api:does-not-exist` → new Pods
  `ErrImageNeverPull`, the old API Pods kept serving (`/health` 200 throughout, because
  `maxUnavailable: 0`); `helm rollback paintops 2` → revision 4 "Rollback to 2", healthy.
- Workers: 8 scenarios then `rollout restart deploy/worker`: all 8 jobs `done`. 6 scenarios
  then deleting both busy worker Pods: each logged `draining`, finished its runs, stopped
  with 0 requeued. With `WORKER_DRAIN_SECONDS=0`: 4 running jobs handed back, taken by the
  new Pods as `continue`, all finished at `awaiting_approval` with 4 findings and one
  review pause each, as an uninterrupted run (and two `run_started` steps).
- The job-queue tests also pass against Postgres 17 (temporary container, selector event
  loop on Windows): 15 passed.

Tests: 204 passing, 1 skipped on SQLite. New: `tests/test_job_queue.py` (a job is taken once, a second worker
gets none, a second API Pod sees it at once and cannot queue it again, finishing ends the
wait; a handed-back job continues with no input; queue mode pins the shared default model;
an API manager and a worker in one loop run a scenario to review and the approval to a
ticket) and `tests/test_helm_chart.py` (the chart's copies of the n8n and Grafana files
equal the originals; no stale copies).

Decisions:
- **Traefik** is the Ingress controller: the plan names none; kind ships none on Windows
  (its guide now relies on cloud-provider-kind), and ingress-nginx was retired in March
  2026 (repository archived, no more fixes). Installed from its Helm chart.
- **metrics-server** added to the cluster: the HPA cannot read Pod CPU without it.
- Raw manifests cover the PaintOps core (Postgres, init, API, worker, web, vision,
  equipment agent, Ingress); the chart adds n8n, Mailpit, Langfuse, Prometheus, Grafana.
- The queue is a mode (`RUN_EXECUTOR`), not a replacement: Compose and the tests keep
  in-process runs, so the Compose stack is unchanged. Workers poll the table (0.5 s), no
  LISTEN/NOTIFY.
- API Pods follow steps from the table rather than a pub/sub service: Postgres is the
  only thing they share.
- Images are built locally and loaded with `kind load` (`imagePullPolicy: Never`, tag
  `k8s`); Phase 14 pushes them to a registry. The web image for the cluster is built with
  an empty `VITE_API_BASE` (same host as the API).
- The chart's `files/` are copies of `n8n/` and `observability/grafana/` (a chart cannot
  read outside its folder), guarded by a test.
- vLLM stays on the host GPU; `LLM_BASE_URL` is `http://host.docker.internal:8001/v1`.

## Phase 14 — CI/CD and free public deployment 🔶

Branch `v3/14-cicd-deploy` · lab `learn/labs/14-cicd-basics/` · lesson
`learn/14-cicd-deploy.md` (both local only)

**The code is done; the public URL is not live.** It needs your accounts (Oracle Cloud,
Vercel, DuckDNS) and the images that the merge to `main` publishes. Steps:
`deploy/oracle/README.md`.

Built:
- Lab L14: a toy app with lint, a test matrix, a gated image build and GHCR.
- **Pipeline** (`.github/workflows/ci.yml`): ruff and eslint; pytest on SQLite and Postgres;
  web build; `evaluate.py --gate` (demo mode, exit 1 below the required scores); Helm lint
  and render (local and public values), shellcheck, Compose check; then four images for
  amd64 and arm64 (native runners, GitHub cache), a Trivy scan that fails on a critical
  vulnerability with a fix, and a push to `ghcr.io/chinmoy-04/paintops-*` from `main`
  (`main`, `sha-<commit>`) and `v*` tags (`1.2.3`). Pull requests push nothing. Actions are
  pinned to commits.
- **Read-only mode** (`PUBLIC_READ_ONLY`, `app/api/security.py`): one app-wide dependency
  refuses every write without the API key (403). `/health` reports `read_only`; the UI
  shows a banner and turns its write controls off (`web/src/components/read-only.tsx`).
- **Public mode of the chart** (`public.*`, `templates/public.yaml`): only `/api` and
  `/health` on one HTTPS host; per-IP rate limits (10/s, burst 60; search 1/s, burst 5;
  20 open requests) as Traefik middlewares; CronJob `demo-reset` every 6 hours; rendering
  fails if a development secret is used. The default (kind) rendering keeps its objects.
- **Reset job** (`scripts/reset_public_demo.py`): waits for running work, empties and
  reseeds in one transaction, runs six scenarios and two panel images, approves one ticket
  and rejects another. Refuses to run unless the instance is read-only.
- **Oracle files** (`deploy/oracle/`): `setup.sh` (firewall, k3s 1.37.4, Helm 4.3.3 with its
  checksum), `traefik-config.yaml` (Let's Encrypt, HTTP to HTTPS), `make-secrets.sh`,
  `deploy.sh <version>`, `values-public.yaml`, and the guide with the secrets checklist.
- **n8n error emails**: at most one per workflow per 30 minutes; the next email says how
  many were held back.
- Web image: `apk upgrade`, which removed its one critical finding (`brotli-libs`).

Verified (2026-12-21/22, on this PC):
- Tests: 209 passed, 2 skipped on SQLite. The new reset test had never run on Postgres and
  failed there in CI on #28 (a job without its investigation); fixed on
  `fix/14-postgres-test`, where the whole suite passes on Postgres in Linux (211 tests). Evaluation gate passes (47 s) and exits 1
  when a score is below the requirement. Lint, web build, actionlint and shellcheck clean.
- A disposable k3s 1.37.4 with the real `traefik-config.yaml`, `make-secrets.sh` and
  `deploy.sh`: first install 3 min 13 s, reset job included; update 9 s (1 of 90 `/health`
  polls got a 502); a version that does not exist was rolled back by itself. Total memory
  of the Pods about 3.2 GB.
- From outside it: writes 403; `/metrics`, `/docs`, `/` and the Grafana host 404; CORS only
  for the UI's address; 429 above the limits; Traefik sees the client's own address; HTTP
  redirects to HTTPS; Traefik asks Let's Encrypt for the certificate.
- n8n with the API down for 2 minutes: 4 notification failures sent 2 emails.
- The UI against a read-only API in the browser: every write control disabled, navigation
  works, no console errors.
- `setup.sh` in an Ubuntu container with Oracle-like firewall rules, with the k3s installer
  replaced by a stub; running it twice changes nothing.
- All four images build for arm64 (emulated here), and pass the critical vulnerability gate
  on amd64.

Not verified: the pipeline on GitHub (it runs when the PR is opened), pushes to GHCR (only
after the merge), a real Oracle VM, a real certificate, and the Vercel deployment.

Decisions:
- **Host** (your choice): the UI on Vercel, the rest on one Oracle Always Free VM with k3s
  and the chart. Oracle's allowance is now 2 Arm cores and 12 GB. Hugging Face Docker Spaces
  need a paid plan; Render's free Postgres expires after 30 days; Google's free VM is too
  small. Fallback: Render + Neon with a slim read-only API.
- Strictly read-only (your choice). Defaults used, as you did not change them: names `paintops-demo`, reset
  every 6 hours, no hosted LLM.
- Deploying is one command on the VM, not a pipeline job: GitHub then holds no key to it.
- ruff checks for real errors only (`E4`, `E7`, `E9`, `F`), so no code was reformatted.

### The fallback: Vercel, Render and Neon (2026-12-28)

Branch `deploy/render-neon-vercel`. Your choice, because Oracle has no free capacity. It needs your
accounts; steps: `deploy/render/README.md`.

- **Render** (`render.yaml`, `deploy/render/Dockerfile`): the read-only API in 512 MB. The search models
  run as the authors' 8-bit ONNX files (`app/rag/onnx_models.py`, `ONNX_DIR`), without PyTorch. Every
  library is pinned (`constraints.txt`): tokenizers 1.0 broke the first build. The full stack is unchanged.
- **Demo data** (`.github/workflows/demo-data.yml`, `refresh-demo.sh`): once a day the runner starts the API, the
  equipment agent (A2A) and the vision service against Neon and runs the existing reset job.
- **Neon**: accepts its `postgresql://` address; pools check a connection before use, because Neon drops them.
- **UI** (`web/vercel.json`, `VITE_PUBLIC_DEMO`): says when the free server is waking up, plays recorded runs
  meanwhile, and asks again for what failed.

Measured here, image limited to 512 MB without swap and 0.1 CPU, Postgres 17 beside it: ready after 26 s; 333 MB
at most; first search 16 s, then under 2 s; a live run with the key 19 s; reads work after all database connections
were cut. Retrieval, ONNX against PyTorch: recall@5 0.92 and 0.92, recall@3 0.79 and 0.82, MRR 0.94 and 0.95,
context recall 0.80 and 0.90. The data job: 71 s after its installation.

Not verified: anything on the real Render, Neon and Vercel, and the workflow on GitHub.

## Phase 15 — Capstone ✅

Branch `v3/15-capstone` · no lab (none planned) · learning index `learn/00-index.md` (local)

Built:
- **The shift scenario** (`scripts/run_shift.py`): plays a whole shift on the running Compose
  stack through its public surfaces and makes 25 checks: an event through the n8n webhook,
  orange peel in BOOTH-03 (revise, approve, one ticket), dust in BOOTH-07 twice (the second
  recalls the first, then is rejected), three panel images (clean, defect, and one the model
  is unsure about, labelled by a person), BOOTH-03 again with the reviewer's comment
  recalled, the n8n line simulator switched on until it sends an event, then the emails in
  Mailpit, the traces in Langfuse, the runs in Prometheus and both Grafana dashboards.
  `tests/test_shift.py` runs the scripted part in this process, so CI covers it.
- **Docs:** README brought up to date, `docs/ARCHITECTURE.md` (services, agent graph, one
  defect as a sequence, deployments; replaces `architecture.mmd`), `docs/PORTFOLIO.md`,
  a 3-minute script at the top of `docs/DEMO.md`, `learn/00-index.md` (local).
- **The recorded demo** (2:33, 1080p, music, captions, no voice): `learn/media/15-demo.mp4`,
  local, 71 MB. A 3D opening and closing on the plant floor (`hyperframes` and three.js, the
  app's own models), part of the 5A booth tour film, and real recordings of one shift on
  `paintops-ft`, at true speed or slightly slower. Source: `learn/film/`. `docs/demo.gif` is
  now 15 s of it (5 MB); the old storyboard and `scripts/make_demo_gif.py` are gone.

Found and fixed while rehearsing:
- **The equipment agent could time out with the real model.** One model reply ran to the
  context limit (90 s), past the 30 s limit, twice in one run: the case took 65 s and its
  equipment check was reported missing. The agent now caps a reply at 512 tokens (a normal
  one is under 300; PaintOps reads only its tool log). The rambling was rare and was not
  reproduced on purpose, so the cap is known to be harmless in normal runs, and to limit
  the length by design.
- **The live graph showed the wrong node waiting** while an image waited for its label
  ("Human review" instead of "Label image"), and did not finish after "no defect"
  (`web/src/lib/graph.ts`).

Verified (2026-12-22/23, on this PC, in a separate Compose project with fresh volumes):
- The whole shift: with the scripted model 9 investigations, 0 failed checks, 3 min 7 s; with the real model (`paintops-ft`) 9 investigations, 0
  failed checks, 5 min 6 s. In that run all 26 specialist findings were `ok`.
- 210 tests passed, 2 skipped (SQLite); ruff, eslint, web build and the evaluation gate pass.
- 3D frame rate on the integrated GPU (Radeon 780M, 1920 x 1080, each frame finished before
  the next): booth close-up 183 fps, plant floor 418 fps. RTX 5060: 479 and 848.

Not verified: the tests on Postgres (CI runs them), the film's sound by ear (it was measured:
-16 LUFS), and anything on the public URL.

After the merge (you):
1. ~~Tag `v3.0`~~ pushed 2026-12-24. The tag publishes the images as `3.0` once its CI run is
   green.
2. Make a GitHub release from the tag and attach `docs/learn/media/15-demo.mp4`.
3. When Oracle has capacity: `deploy/oracle/README.md`, then `deploy.sh 3.0`.

After the merge, on `fix/ci-push-retry`: CI tries each image push up to three times. On two
`main` runs (#29, #30) the first attempt failed on arm64 images only, #30 with GHCR's `unknown
blob`; a rerun passed both times. The cause is not proven (possibly the amd64 and arm64 jobs
pushing the same layers at once).

## Known gaps (assigned to later phases)

| Gap | Fixed in |
|---|---|
| ~~`DecisionRequest` and the API don't accept `revise` yet~~ | done in Phase 2 |
| ~~The imported n8n ingestion workflow does not send `X-PaintOps-Key`, so it now gets 401~~ | done in Phase 6 |
| ~~Runs are in-process asyncio tasks: a run in progress when the API stops is cancelled and its investigation stays `processing`~~ On Kubernetes a stopping worker hands its runs back to the queue; Compose keeps in-process runs | done in Phase 13 (worker + job queue) |
| ~~`/history` returns full state at every checkpoint (about 48 KB for one run)~~ `?summary=true` gives a light list | done in Phase 10 (the full list stays for tools) |
| ~~The web UI is not in Compose~~ | done in Phase 4 |
| No migrations: a database created before Phase 0 (for example an old `data/paintops.db`) fails with `no such column: investigations.findings_json`, and the UI shows "Cannot reach the PaintOps API" (a 500 has no CORS header). Use a fresh `DATABASE_URL`. Compose now starts on a fresh Postgres; still no migrations tool, so a schema change needs `docker compose down -v` | Later phase that changes the schema |
| ~~`VITE_PAINTOPS_KEY` is compiled into the browser bundle, so it is a development key only~~ | done in Phase 6 (nginx / Vite proxy adds the key) |
| ~~`DEMO_MODE=false` raises an error until vLLM is added~~ | done in Phase 5 |
| ~~`notify` only queues after approve/reject; "approval needed" notifications are not sent~~ | done in Phase 6 |
| ~~`evaluation/evaluate.py` still scores the old demo rules, not the graph~~ | done in Phase 7 |
| ~~`/health` stays 200 while Postgres is down (it does not check the database)~~ | done in Phase 8 |
| ~~The API contacts the Hugging Face Hub when it first loads the embedding model, even though `init` cached it~~ | done in Phase 9 (HF cache, `HF_HUB_OFFLINE=1`) |
| ~~The `vllm` service has not been run yet (GPU passthrough, model choice)~~ | done in Phase 5 |
| With the real 3B model, findings can state facts no tool returned (a made-up batch id when the process agent called no tools; orange peel named in a fisheye run; misread numbers). Validation checks the JSON's shape, not its truth. Phase 10: the critic lowers claims its tool results do not support, but the text stays as written (judge groundedness 0.59). Phase 12: the environment specialist gets its deltas from `compare_telemetry`; with `paintops-ft` judge 0.84 vs base 0.64, but the history specialist sometimes writes a count no tool returned (77% of held-out findings grounded) | Later model work (a larger model) |
| ~~The real model sometimes calls no tools~~ Phase 10: the critic sends such a specialist back once; 12 runs still call no tool after it (5 process, 7 history) and are lowered to "not assessed". Phase 12: the fine-tuned model calls every tool (0 no-tool runs) | done in Phase 12 (with `paintops-ft`) |
| ~~`evaluation/` has no run against the real model~~ (done in Phase 7; demo mode stays the default in Compose and CI) | done in Phase 7 |
| ~~Real model: every specialist with nothing to find still reports a cause at confidence >= 0.5 (false alarm 100%)~~ The critic lowers it to the rule-based reading: 0% after the critic in Phase 10 (98% before). Phase 12: 7% before the critic with `paintops-ft` | done in Phase 10 (critic); reduced in Phase 12 |
| ~~Real model: the process agent searches SOPs with generic words, never the defect; the expected SOP comes back in 47% of cases~~ The search is now rewritten from the event: 86% in Phase 9. Specialists still skip their tools sometimes (5 runs) | Phase 9 done (retrieval); Phase 10 (dynamic planning) for skipped tools |
| Real model, Phase 9 vs Phase 8: severity in band 94% → 86%, planted signal 93% → 85%, judge groundedness 0.65 → 0.57. Phase 10: severity 94%, signal 85%, judge 0.59; the cause of the Phase 9 drop was not isolated | Later evaluation work |
| The evaluation's signal check matches label keywords; it scored one correct finding ("increase in fisheye craters") as a miss. The Phase 8 judge scores groundedness, not the signal, so this check is unchanged | Later evaluation work |
| ~~The grounding check covers identifiers only, not numbers~~ | done in Phase 8 (the LLM judge checks numbers, including computed ones) |
| Every demo scenario event is timed at the same moment of the seeded window, so earlier runs count as recurrences: after a few runs even `booth08_minor` goes to review. Demo from a fresh volume (`docker compose down -v`) | Later phase if scenarios need to repeat |
| ~~`retrieve_sops` builds the embedding model on every call (about 10 s per call)~~ | done in Phase 9 (both models loaded once: first search 6.3 s, then 0.11 s in the API container) |
| ~~The SOP list on a ticket can repeat a doc id (two chunks of the same SOP)~~ | done in Phase 9 (one result per document, and the citation check keeps one per document) |
| ~~The legacy `app/services/analysis_service.py` LLM path (`LLM_PROVIDER=ollama`, `ChatOllama`) is unused by the graph and was left as is~~ | removed 2026-12-19 (Phase 11 branch) |
| ~~Dev defaults: Postgres password `paintops`, API key `paintops-dev-key`~~ | done in Phase 14 for the public demo (`make-secrets.sh`) |
| Plant-feed items carry no booth id; the 3D floor looks it up through `/api/investigations` | Add `booth_id` to feed items if a later phase changes the stream |
| `booth.html` is a committed build: editing `web/sims/booth/` needs a rebuild with the toolkit (`web/sims/README.md`) | Later phase (not in the Phase 14 scope) |
| The prepared `.glb` files are committed builds: changing one needs the original downloads in `web/models-src/` (git-ignored, from Sketchfab with an account) and `prepare.mjs` | Keep as is (the sources are 65 MB and licensed per download) |
| ~~Frame rate was measured on the RTX 5060 only~~ | done in Phase 15 (Radeon 780M: 183 fps booth, 418 fps floor) |
| The 3D floor redraws every frame while it is shown (the traffic moves), unless reduced motion is on | Pause off-screen if a later phase profiles the UI |
| A notification marked `failed` (three SMTP failures) is never retried; there is no requeue route | Later phase if needed |
| ~~The error workflow emails once per failed run: a long API outage sends one email every 30 s~~ | done in Phase 14 (one per workflow per 30 minutes) |
| Mailpit keeps mail in memory: a restart empties the inbox (the outbox rows stay `sent`) | Keep as is (demo inbox) |
| The n8n editor's changes are replaced at the next start (`start.sh` re-imports `n8n/`); the simulator goes back to off | Keep as is (files are the source of truth) |
| Escalation age is measured from the investigation's creation, not from its latest draft | Later phase if revisions get their own timing |
| The Workflows page still shows only the LangGraph graph; n8n workflows are seen in the n8n editor (:5678) | Not in the plan; ask if wanted |
| ~~Anyone who can open the UI can start demo scenarios (the proxy adds the key)~~ | done in Phase 14 (`PUBLIC_READ_ONLY`) |
| `scripts/models/tree.mjs` reads the raw downloads only (compressed outputs need `gltf-transform inspect`) | — |
| The toolkit's `sfx/synth.py` hardcodes another machine's ffmpeg path; only its recorded-sample helper uses it (the booth score does not) | Keep as is (the demo score uses no samples) |
| ~~Remote tool steps arrive together after the A2A call returns, with no per-tool timing~~ The live view still gets them together; the Langfuse trace has per-tool spans from the agent | done in Phase 8 (in the trace) |
| The Workflows page still draws the equipment specialist's local subgraph in `a2a` mode | Ask if wanted |
| ~~Langfuse and Grafana run with development secrets (keys, salt, encryption key, passwords in Compose defaults)~~ | done in Phase 14 (Grafana gets its own; Langfuse is off in public) |
| Langfuse v4 scores can't be read back through its public API (they show in the UI and are stored in ClickHouse) | Keep as is unless a later phase reads them |
| The equipment agent's own logs are plain text, not the API's JSON lines | Later phase that touches the agent |
| The LLM judge relies on the 3B model splitting a finding into one-fact claims; it often merges a true and an invented part, and the whole claim is then rejected | A larger judge model (not fine-tuned in Phase 12) |
| The A2A call to the equipment agent has no auth of its own (reachable only inside the Compose network); the agent authenticates to the API with the shared key | Keep as is (no public address in the Phase 14 deployment) |
| The full search can return fewer than `SOP_TOP_K` (3) documents: the reranker reads the top 12 chunks, and they can come from only two documents (orange peel on a basecoat booth gives 2) | Later retrieval work if a shorter list matters |
| `init` itself still asks the Hub when it checks the cached models ("unauthenticated requests" warning); the API does not | Keep as is (`init` is where the models are fetched) |
| With the real model the remote agent sometimes calls `get_booth_defect_mix` twice (once with a wider window); the latest result wins, as in local mode. Not changed in Phase 10 (harmless) | Keep as is |
| Phase 10 real-model runs take about 20 s per case (8 s in Phase 9): the history specialist, the send-back round (34 of 36 cases) and two more model calls. One case took 191 s. Phase 12: 11.2 s per case with `paintops-ft` (the base critic still sends back 36) | Reduced in Phase 12; the send-backs remain |
| The model supervisor asks for a second round often (16 of 36 cases) with reasons the 3B model invents. Phase 12: the supervisor and critic always use the base model, so this is unchanged with `paintops-ft` (36 send-backs) | Later model work, or limit it if the time matters |
| Memory in SQLite runs (venv without Postgres) is an `InMemoryStore`: it is lost when the API stops | Keep as is (Compose uses Postgres) |
| A fork copies the state only; it does not show the original's steps up to the checkpoint in its live view (it starts from the fork point) | Later UI work if needed |
| The schema changed (fork columns, `event_id` no longer unique): an old database needs `docker compose down -v` (still no migration tool) | Later phase that changes the schema again |
| The vision model is trained and tested on synthetic panels only; nothing is known about real photos | Keep as is (everything stays synthetic) |
| Labelled images are stored with the person's label but nothing feeds them back into training | Later phase if retraining is wanted (lesson 11, exercise 3) |
| The labelling threshold (0.9) is a setting, but the Image tab's text does not show it | Later UI work if the threshold changes |
| ~~Images are stored in Postgres (`event_images.image_data`); there is no size cap per day or clean-up~~ | done in Phase 14 for the public demo (reset job) |
| `vision/train.py` is not run in CI (needs the GPU and the dataset); the committed model is tested instead | Keep as is |
| The fine-tuned model finds fewer planted signals than the base with the critic (67% vs 89% on the Phase 8 suite) | Later model work (more varied targets, or real-model findings the judge accepts) |
| The A2A equipment agent keeps its own `LLM_MODEL`: the switch and A/B do not change it in `a2a` mode (the evaluation runs it locally) | Later phase that touches the agent |
| The adapter is not in git; a fresh clone serves the base only until `train.py` is rerun (1 h 31 min) | Keep as is (120 MB) |
| `finetune/train.py` and `heldout.py` are not run in CI (GPU, vLLM) | Keep as is |
| A worker killed outright (OOM, node lost, `kill -9`) leaves its job `running`: the investigation stays active (no decision, no fork) until the row is fixed by hand (`update run_jobs set status='queued', mode='continue', payload_json=null, worker=null where job_id=...`). No heartbeat or reaper | Later phase if needed |
| A run handed back to the queue repeats the step that was cut off (a second `run_started`; tool calls of that step run again) | Keep as is |
| The index volume is ReadWriteOnce: API and worker Pods share it on kind's single node only | Keep as is (the public demo is one node) |
| ~~The cluster's images are built locally and loaded with `kind load`~~ | done in Phase 14 (GHCR) |
| ~~Secrets in `values.yaml` and `deploy/k8s/02-secret.yaml` are development values~~ | done in Phase 14 (checklist; the chart refuses them in public) |
| The two Compose dashboards' top links point to `localhost:8080` / `:3000`, wrong in the cluster | Later UI work if needed |
| ~~No `helm lint` or chart render in CI yet~~ | done in Phase 14 |
| `paintops_runs_total` per worker Pod starts at its first run, so `increase()` misses that first run after a Pod is replaced | Keep as is |
| On Windows, the API tests against Postgres fail (async psycopg cannot use the `ProactorEventLoop`); the same on `main`. CI runs them on Linux | Keep as is (or a selector event loop for local Windows runs) |
| The public URL is not live: Oracle Frankfurt had no free A1 capacity on 2026-12-22, so there is no VM. Vercel + Render + Neon is ready instead (2026-12-28) | You, with `deploy/render/README.md` |
| On a first install the API and the worker can both create the pgvector extension; the loser restarts once and recovers | Later phase if needed |
| An update can fail a request or two while the old API Pod stops (no `preStop` delay) | Later phase if needed |
| Two n8n workflows failing in the same second can each send one extra error email (static data has no lock) | Keep as is |
| The first SOP search after an API restart is slow (more than 15 s in the rehearsal): the models load then | Keep as is (the demo did not need it) |
| `line02_fisheye` on fresh data is monitored (2 recurrences, the policy needs 3), but its description in `app/services/scenarios.py` says it waits for review; the UI's text is right | Later phase that touches the scenarios |

## Decisions and deviations

- The expanded master plan (`MASTER_PLAN.md`) replaces the earlier 8-phase plan. Phases
  0–7 keep their agreed scope; phases 8–15 and the basics labs are added.
- Phase 2: no deviations. Leftover uncommitted Phase 2 edits from an earlier chat were
  discarded at your request, and the phase was built from a clean `main`.
- 2026-12-08: **Phase 7A added** (equipment specialist as a Microsoft Agent Framework
  service over A2A; PaintOps still runs `assess()`), after Phase 7 because it needs
  Postgres and Compose (4), a real model (5) and the graph evaluation (7). Numbered 7A so
  Phases 8–15 keep their numbers. Deploying it to AWS Bedrock AgentCore was **not** added:
  it is pay-per-use and the plan says nothing paid. The free Phase 14 host can run the A2A
  agent as a second container instead.
- 2026-12-08, Phase 3: PRODUCT.md and DESIGN.md added; the Control room split into
  Shift and Demo views (details in the Phase 3 entry).
- 2026-12-08, after Phase 3: **`docs/learn/` is no longer on GitHub.** Labs and lessons
  are still written every phase but stay on disk (git-ignored). Old commits still contain
  the files up to Phase 3 (history was not rewritten). Links to `learn/` in this file work
  locally only.
- 2026-12-08: **Phase 4A added** (3D plant view), right after Phase 4; "a 3D scene" is no
  longer out of scope. Skills used: `teardown` for the booth close-up simulator,
  `ui-ux-pro-max` / `impeccable` / `design-taste-frontend` for the R3F plant floor and its
  fit with `DESIGN.md`; `hyperframes` and the 4A booth film go to the Phase 15 demo video.
  `spark-gaussian-splats` is **not** used (no booth capture; making one would need a scan
  or a likely paid service). **Open question for 4A:** whether a 3D agent graph is kept;
  you decide after seeing the preview built at the start of that phase. Other UI changes
  are not decided yet.
- Phase 4: no deviations.
- 2026-12-08, Phase 4A: **3D agent graph dropped** after the preview (your decision).
- Phase 5: no deviations. Detail chosen in the phase: with a real model, the model writes
  `hypothesis`, `confidence` and `evidence` (validated as `FindingDraft`, one repair), and a
  finding still invalid after the repair becomes a `failed` Finding rather than falling
  back to the demo rules. `vllm` takes 70% of GPU memory (the laptop GPU also drives the
  display).
- 2026-12-09: **Phase 5A added** (real 3D models from Sketchfab, all CC-BY): the Ace '11
  car shell in the close-up, the Generic passenger car pack on the 3D floor, a generic
  paint robot in place of the side reciprocators, a spray gun model. No conveyor model
  (your choice), no branded cars, not the robot modelled on a real product. Runs after
  Phase 5; numbered 5A so later phases keep their numbers.
- 2026-12-09, Phase 5A: no plan deviations. Details chosen in the phase (robot credit
  name, its printed model name painted out, scales, the extended conveyors) are in the
  Phase 5A entry.
- Phase 6: no plan deviations. Details chosen in the phase (n8n 3.5.5 and its start-up
  order, the browser key proxy, the simulator off by default) are in the Phase 6 entry.
- Phase 7: no plan deviations. Details chosen in the phase (graph state rather than the API, SQLite per case, the demo column as a wiring check, no score gate yet) are in the Phase 7 entry.
- Phase 7A: no plan deviations. Details chosen in the phase (JSON text parts for the tool log, the sync/async node, the in-process stack for tests and the evaluation) are in the Phase 7A entry.
- Phase 8: no plan deviations. Details chosen in the phase (Langfuse v4 sharing the PaintOps Postgres, the judge's computed claims, Prometheus on port 9190) are in the Phase 8 entry. The n8n alerting gap was assigned to Phase 8 in this log but is not in its plan; left open for you to decide.
- Phase 9: no plan deviations. Details chosen in the phase (hand-written BM25, deterministic rewrite without booth words, `all` tags, 200-character chunks, relabelled SOP expectations, graph walk rules) are in the Phase 9 entry.
- 2026-12-19, Phase 10 chat: **Postgres image changed to `pgvector/pgvector:pg17`** (your decision): the `PostgresStore`'s semantic search needs pgvector. Recorded in `MASTER_PLAN.md`. Other details chosen in the phase (critic as a node, memory for monitored outcomes, the severity cap across the send-back, forks as investigations sharing the event) are in the Phase 10 entry.
- 2026-12-19, Phase 9 chat: **n8n error-email throttling assigned to Phase 14** (your decision); added to its scope in `MASTER_PLAN.md`.
- Phase 11: no plan deviations. Details chosen in the phase (training venv on the host, Grad-CAM inside the ONNX graph, `unclassified` placeholder and a new table instead of a reset, `record_no_defect`, JSON base64) are in the Phase 11 entry.
- 2026-12-19, Phase 11 chat: **removed the unused `ChatOllama` path** (your request): `analysis_service.py` keeps only `demo_severity` and `demo_cause_hypothesis`; the `LLM_PROVIDER` and `OLLAMA_BASE_URL` settings and the `langchain-community` dependency are gone. Ollama still works as a fallback through its OpenAI-compatible `/v1` at `LLM_BASE_URL`.
- Phase 12: no plan deviations. Details chosen in the phase (demo-mode targets, scripted approvals, memory dropout, `?limit=`, POST for the switch, the vLLM shell entrypoint, adapter not committed) are in the Phase 12 entry.
- Phase 13: no plan deviations. Details chosen in the phase (Traefik as the Ingress controller, metrics-server, the queue as a mode with Compose unchanged, the core in raw manifests and the rest in the chart, copies of the n8n and Grafana files in the chart) are in the Phase 13 entry.
- Phase 14: no plan deviations. The host was chosen at the start, as planned; details are in the Phase 14 entry and `MASTER_PLAN.md`.
- 2026-12-21, Phase 14 chat: **a large UI redesign is wanted after all phases** (your idea: very animated, Three.js and WebGPU shaders with [vgpu](https://vgpu.sh)). Not part of Phase 15; you will plan it separately.
- Phase 15: no plan deviations. The film stays local like the earlier ones; only the GIF is committed.
- No other deviations so far.

## Next: the plan is complete

Phase 15 is the last phase of `MASTER_PLAN.md`. There is no next phase to start. Left to you:

- The open steps under *After the merge* in the Phase 15 entry (release, public demo).
- **The UI redesign** you want (Decisions, 2026-12-21) is a new project: plan it in a new chat
  and add it to `MASTER_PLAN.md` before building.
- The open rows of *Known gaps*, if you want to keep going.

Useful for any later work:
- `scripts/run_shift.py` is the quickest check of the whole stack. It needs fresh data. To
  keep your own volumes, use another project: `COMPOSE_PROJECT_NAME=paintops-shift`.
- CI fails if `ruff check .` or `evaluate.py --gate` fails. After editing `n8n/`, copy the
  files to the chart (`tests/test_helm_chart.py`).
- The tests share one database file: parallel groups need separate copies of the repository.
- Cluster: `deploy/README.md`. No kind cluster exists now. Docker Desktop is at
  `D:\Docker\DockerDesktop`; `kind` and `helm` are in `~/bin`.
- Evaluation with the real model: `LLM_BASE_URL=http://localhost:8001/v1`,
  `PYTHONIOENCODING=utf-8`, `python evaluation/evaluate.py --mode llm --judge --model
  paintops-ft` (10 to 20 minutes); set the `LANGFUSE_*` variables to trace it.
- Venv: `pip install -e ".[dev]"`, then the `requirements.txt` of `agents/equipment_maf` and
  `vision`.
