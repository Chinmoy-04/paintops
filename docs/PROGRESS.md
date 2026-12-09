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
| 5A | Real 3D models (added 2026-12-09) | ⏭ next | — |
| 6 | n8n workflows | not started | — |
| 7 | See `MASTER_PLAN.md` | not started | — |
| 7A | Equipment specialist on Microsoft Agent Framework, over A2A (added 2026-12-08) | not started | — |
| 8–15 | See `MASTER_PLAN.md` | not started | — |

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

## Known gaps (assigned to later phases)

| Gap | Fixed in |
|---|---|
| ~~`DecisionRequest` and the API don't accept `revise` yet~~ | done in Phase 2 |
| The imported n8n ingestion workflow does not send `X-PaintOps-Key`, so it now gets 401 | Phase 6 (hardened ingestion) |
| Runs are in-process asyncio tasks: a run in progress when the API stops is cancelled and its investigation stays `processing` (no automatic recovery) | Phase 13 (worker + job queue) |
| `/history` returns full state at every checkpoint (about 48 KB for one run); the Phase 3 UI does not use it | Trim if a later phase reads it |
| ~~The web UI is not in Compose~~ | done in Phase 4 |
| No migrations: a database created before Phase 0 (for example an old `data/paintops.db`) fails with `no such column: investigations.findings_json`, and the UI shows "Cannot reach the PaintOps API" (a 500 has no CORS header). Use a fresh `DATABASE_URL`. Compose now starts on a fresh Postgres; still no migrations tool, so a schema change needs `docker compose down -v` | Later phase that changes the schema |
| `VITE_PAINTOPS_KEY` is compiled into the browser bundle, so it is a development key only | Phase 6 (ingestion hardening) |
| ~~`DEMO_MODE=false` raises an error until vLLM is added~~ | done in Phase 5 |
| `notify` only queues after approve/reject; "approval needed" notifications are not sent | Phase 6 |
| `evaluation/evaluate.py` still scores the old demo rules, not the graph | Phase 7 |
| `/health` stays 200 while Postgres is down (it does not check the database) | Phase 8 (observability) |
| The API contacts the Hugging Face Hub when it first loads the embedding model, even though `init` cached it (a warning, not an error) | Phase 9 (RAG) |
| ~~The `vllm` service has not been run yet (GPU passthrough, model choice)~~ | done in Phase 5 |
| With the real 3B model, findings can state facts no tool returned (a made-up batch id when the process agent called no tools; orange peel named in a fisheye run; misread numbers). Validation checks the JSON's shape, not its truth | Phase 7/8 (evaluation), Phase 10 (self-critique), Phase 12 (fine-tuning) |
| The real model sometimes calls no tools; the finding then says `Not checked: …` but still gives a hypothesis | Phase 10 (dynamic planning / self-critique) |
| `evaluation/` has no run against the real model; demo mode stays the default in Compose and CI | Phase 7 |
| The legacy `app/services/analysis_service.py` LLM path (`LLM_PROVIDER=ollama`, `ChatOllama`) is unused by the graph and was left as is | Remove when a later phase touches it |
| Dev defaults: Postgres password `paintops`, API key `paintops-dev-key` | Phase 14 (deployment secrets) |
| Plant-feed items carry no booth id; the 3D floor looks it up through `/api/investigations` | Add `booth_id` to feed items if a later phase changes the stream |
| `booth.html` is a committed build: editing `web/sims/booth/` needs a rebuild with the toolkit (`web/sims/README.md`) | Phase 14 (CI could build it) |
| The toolkit's `sfx/synth.py` hardcodes another machine's ffmpeg path; only its recorded-sample helper uses it (the booth score does not) | Phase 15 (if the demo score needs samples) |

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
- No other deviations so far.

## Next phase: start here — Phase 5A, real 3D models

- **Before starting:** check that `main` contains Phase 5 ([#13](https://github.com/Chinmoy-04/paintops/pull/13))
  and that its CI passed, then confirm the Phase 5A scope in one short message.
- **Branch:** `v2/05a-models` from an up-to-date `main`.
- **Lab first:** L5A (see the labs table in `MASTER_PLAN.md`): glTF basics. No PaintOps code.
- **Then the phase scope:** `MASTER_PLAN.md`, Phase 5A. Ask for the four downloads first
  (your Sketchfab account): Ace '11, Generic passenger car pack, Robotic Manipulator (low
  poly), Spray Gun, all glTF. Check each licence again, inspect each file, and check that
  the robot's joints are separate nodes before anything else (if not, stop and ask).
- **Where the 3D code is:** `web/src/components/plant3d/PlantFloor3D.tsx` (floor),
  `web/sims/booth/` (close-up; rebuild and film commands in `web/sims/README.md`). The
  `teardown` toolkit is at `docs/learn/tools/teardown` (git-ignored, commit `a91262a`).
- **Running the stack:** as in Phase 5 below (demo mode needs no GPU). The built-in browser
  pane must be visible for WebGL pages to draw (a hidden pane pauses animation frames).
- **After Phase 5A:** Phase 6 (n8n workflows), notes below.

### Then Phase 6, n8n workflows (notes written at the end of Phase 5)

- **Before starting:** check that `main` contains Phase 5A (the `v2/05a-models` PR) and that
  its CI passed, then confirm the Phase 6 scope in one short message.
- **Branch:** `v2/06-n8n` from an up-to-date `main`.
- **Lab first:** L6 (see the labs table in `MASTER_PLAN.md`): a first workflow with a
  trigger, an HTTP request, IF, expressions and credentials. No PaintOps code.
- **Then the phase scope:** `MASTER_PLAN.md`, Phase 6. Known gaps it closes: the imported
  ingestion workflow sends no `X-PaintOps-Key` (401), `VITE_PAINTOPS_KEY` is a dev key in
  the bundle, and "approval needed" notifications are not sent.
- **Running the stack:** Docker Desktop is at `D:\Docker\DockerDesktop`; add
  `/d/Docker/DockerDesktop/resources/bin` to Git Bash's PATH. Demo mode is the default and
  needs no GPU. For the real model: `docker compose --profile gpu up -d vllm`, wait for
  `curl localhost:8001/v1/models`, then `DEMO_MODE=false docker compose --profile gpu up -d api`.
  The image and model are cached (Docker image + `hf-cache` volume), so restarts take
  about a minute.
- **GPU memory:** vLLM holds about 5.7 GB while running; stop it
  (`docker compose stop vllm`) before GPU-heavy work.
- **After Phase 6:** Phase 7 (v2 milestone: evaluation, docs, demo).
