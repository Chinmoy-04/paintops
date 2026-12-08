# Lesson 03: The React control room

Phase 2 made every investigation stream its steps over Server-Sent Events. Phase 3 puts a
face on that stream: a React app in `web/` that draws the investigation graph, lights up
each node as its step arrives, replays any run step by step, and lets a reviewer approve,
revise, or reject the drafted ticket. The Streamlit page is gone.

Do [lab L3](labs/03-react-basics/README.md) first if components, state, `useEffect` or
React Flow are new.

Versions used: `react` 19.3.1, `@xyflow/react` 13.0.3, `@tanstack/react-query` 5.108.7,
`motion` 15.0.2, `vite` 8.4.2, `tailwindcss` 4.3.5, shadcn/ui (`base-nova` style on
`@base-ui/react` 1.9.0), `typescript` 6.0.3.

## Watch it run first

Terminal 1, the API on a throwaway database (PowerShell):

```powershell
$env:DATABASE_URL="sqlite:///./data/lesson03.db"; $env:CHECKPOINT_DB_PATH="./data/lesson03_cp.db"; .venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```

Terminal 2, the UI:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173, switch the Control room to **Demo**, and click **Run
scenario** on "Orange peel at BOOTH-03". The page jumps to the investigation: the three
specialists run side by side with particles on their lanes, then the run pauses at
**Human review** (yellow taped corners) and the Review tab opens with the draft. Type a
reviewer name and click **Revise**: the draft node shows `x2`. Then **Approve**: Create
ticket and Notify turn green, and the ticket is on the Tickets screen. Drag the slider
under the graph back to the start and press play to watch the whole run again.

## The screens

| Screen | Route | Reads |
|---|---|---|
| Control room, Shift view | `#/` | `/api/stats`, `/api/booths`, `/api/investigations`, live `/api/events/stream` |
| Control room, Demo view | `#/` (toggle) | `POST /api/scenarios/{name}` with `X-PaintOps-Key` |
| Investigation | `#/investigations/{id}` | `/api/graph`, `/api/investigations/{id}`, its `/stream`, `/steps`, `POST .../decision` |
| Review inbox | `#/review` | `/api/investigations?status=awaiting_approval` |
| Tickets | `#/tickets` | `/api/tickets` |
| Workflows | `#/workflows` | `/api/graph` (the graph and each specialist's subgraph) |

The Control room has two separate views because it has two audiences: the shift engineer
(stats, booth floor, recent investigations, live feed) and someone running a demo
(scenario launcher and the live feed). Starting scenarios never clutters the shift view.

## Idea 1: TanStack Query owns every read

Lab L3 fetched with `useEffect` and `useState`. Every screen here would need loading,
error, refetch and caching for that, so the app uses TanStack Query instead:

```tsx
const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 10_000 })
```

- **The key is the cache address.** The sidebar and the stat strip both ask for
  `["stats"]`; there is one request and one cached answer.
- **Invalidation replaces manual refresh.** When the live feed reports `run_finished`,
  the Control room calls `qc.invalidateQueries({ queryKey: ["stats"] })` (and booths,
  investigations, tickets). Every component showing that data refetches.
- **Writes are mutations.** `useMutation({ mutationFn: api.runScenario, onSuccess })`
  gives `isPending` for the spinner and `error` for the alert, then navigates to the new
  investigation.

Where: `web/src/main.tsx` (the client), `web/src/lib/api.ts` (one function per endpoint),
any `useQuery` in `web/src/pages/`.

## Idea 2: reading an SSE stream in the browser

`EventSource` is the browser's built-in SSE client. Two details matter with this API:

1. **The events are named.** The server sets each event's name to the step kind
   (`node`, `tool_call`, …). `source.onmessage` only fires for *unnamed* events, so the
   hook adds a listener per kind. Checked: on a finished investigation, `onmessage` got 0
   events while `addEventListener("node", …)` got 32.
2. **`EventSource` always reconnects.** When the server closes the stream (it sends `end`
   once no run is in progress), the browser opens it again a few seconds later, and keeps
   doing that. Checked: without `close()` the stream reopened 3 times in 7 seconds.
   The hook closes the source when `end` arrives.

Each step carries a `seq`, which is also the SSE event id. The hook keeps the last seq in
a ref and drops anything at or below it, so the replay and the live part never
double-count. A reconnecting browser sends `Last-Event-ID`, and the server skips what it
already sent.

After a decision, the decision endpoint *waits* for the short resumed run, so its steps
are already stored when it answers. The UI then calls `catchUp()`, which fetches
`/steps` and appends the new ones, instead of opening another stream.

The plant-wide feed (`usePlantFeed`) is the same idea without replay: compact items for
every investigation, newest first.

Where: `web/src/lib/sse.ts`.

## Idea 3: the graph is drawn from the API, and its state from the steps

`GET /api/graph` returns the nodes and edges LangGraph compiled. Node ids match the
`node` field of streamed steps, so nothing about the graph is hard-coded in the UI except
human labels.

**Layout** (`layoutGraph` in `web/src/lib/graph.ts`): a depth-first search finds the back
edge of the revise loop (`human_review → draft_ticket`) and ignores it; every other node's
row is its longest distance from `__start__`; nodes sharing a row sit side by side, so the
three specialists line up. `record_*` side exits move to the right of the main path.

**State** (`deriveRun`): a pure function of the graph and the first *N* steps.

- A top-level `node` step marks that node done (and counts visits, so a revised draft
  shows `x2`).
- `plan_investigation`'s payload lists the planned specialists. While the run is live,
  planned specialists that have not finished are *running*; unplanned ones become
  *not planned* once Synthesise is done.
- An `interrupt` with no later `human_review` step means *waiting for a reviewer*.
- An edge is *walked* when its target completed after its source. The lane into the
  latest node, and the lanes into running specialists, are *active*: dashes march and
  particles move along them.

Because state is a function of "the first N steps", **replay is free**: the scrubber
just changes N. `null` means "follow the live end".

Where: `web/src/lib/graph.ts`, `web/src/components/graph/` (`FlowGraph`, `ZoneNode`,
`LaneEdge`), `web/src/components/investigation/Scrubber.tsx`.

### Controlled React Flow keeps its own measurements

The nodes are rebuilt from the run on every render (React Flow's *controlled* mode).
React Flow measures each node after it renders and hides it until it has a size. In
controlled mode those measurements arrive through `onNodesChange`, and if nothing stores
them, the nodes stay hidden. `FlowGraph` keeps them in a small `measured` state and puts
them back on every node.

## Idea 4: the design system is tokens, not one-off colours

`DESIGN.md` records the visual system and `web/src/index.css` holds its tokens. Colour is
shop-floor marking paint and only ever means state: yellow = a human is needed (and the
primary button), blue = running, green = done, red = failed. Status is never colour alone:
every badge has an icon and a word. Components use the tokens (`text-st-wait`,
`bg-card`), never raw hex values, so the whole UI changes from one file.

The shadcn/ui components are copied into `web/src/components/ui/`: they are your code,
styled by the same tokens. The motion is limited to state changes, and
`prefers-reduced-motion` turns off the pulse, the marching lanes, and the particles.

## Things to break

- In `FlowGraph.tsx`, delete the `onNodesChange={onNodesChange}` line. The investigation
  graph renders an empty canvas: the nodes exist in the DOM with `visibility: hidden`.
- In `sse.ts`, replace the `addEventListener` loop with `source.onmessage = onStep`. The
  graph never lights up: no event arrives.
- In `sse.ts`, delete `source.close()` in the `end` handler and watch the Network tab:
  the stream request repeats every few seconds.
- Run Vite on another port (`npm run dev -- --port 5174`). Every request fails with
  "Cannot reach the PaintOps API". The API's CORS list only allows 5173: a request with
  `Origin: http://localhost:5174` gets no `access-control-allow-origin` header. Set
  `CORS_ORIGINS` for the API to fix it.
- Set `VITE_PAINTOPS_KEY=wrong` in `web/.env` and restart Vite. Run scenario shows the
  API's 401 message; reads and decisions still work (they need no key).

## Exercises

1. **Booth filter on the feed.** When a booth is selected on the booth floor, show only
   feed items for that booth's investigations. (Hint: the feed items have only an
   investigation id; join them with the `["investigations"]` query data.)
2. **Step duration in the scrubber.** Make each tick's width proportional to the time
   until the next step, so the slow SOP search stands out. Keep a minimum width so short
   steps stay clickable.
3. **Show the checkpoint.** In the node panel, add a "State at this step" section that
   reads `/api/investigations/{id}/history` and shows the checkpoint `values` closest to
   the replay position.
