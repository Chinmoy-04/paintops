# PaintOps web UI

The React control room for PaintOps (Phase 3). It talks to the FastAPI backend over REST
and Server-Sent Events. The walkthrough is the local lesson
`docs/learn/03-react-control-room.md` (labs and lessons are not on GitHub).

```bash
npm install
npm run dev        # http://localhost:5173 (the API's CORS default allows it)
npm run build      # type-check and build into dist/
npm run lint
```

Settings (copy `.env.example` to `.env`): `VITE_API_BASE` (default
`http://localhost:8000`) and `VITE_PAINTOPS_KEY`, sent as `X-PaintOps-Key` when the
Demo view starts a scenario. Anything named `VITE_*` ends up in the browser bundle, so
this is a development key only.

| Folder | What lives there |
|---|---|
| `src/lib/` | API client and types, SSE hooks, the hash router, graph layout and run state |
| `src/pages/` | The five screens: Control room, Investigation, Review inbox, Tickets, Workflows |
| `src/components/graph/` | The React Flow canvas, zone node, and lane edge with particles |
| `src/components/investigation/` | Replay scrubber, node panel, findings, decision panel |
| `src/components/ui/` | shadcn/ui components (plus Magic UI's number ticker) |
