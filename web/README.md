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
`http://localhost:8000`). Anything named `VITE_*` ends up in the browser bundle, so the
API key is not one: the Demo view's scenario buttons call `/api/scenarios/…` on the
page's own origin, and the server in front adds `X-PaintOps-Key`. With `npm run dev`
that is Vite's proxy (`vite.config.ts`; `PAINTOPS_API_KEY` and `PAINTOPS_API_PROXY` from
your shell, defaults `paintops-dev-key` and `http://localhost:8000`); in Docker it is
nginx (`nginx/default.conf.template`).

| Folder | What lives there |
|---|---|
| `src/lib/` | API client and types, SSE hooks, the hash router, graph layout and run state |
| `src/pages/` | The five screens: Control room, Investigation, Review inbox, Tickets, Workflows |
| `src/components/graph/` | The React Flow canvas, zone node, and lane edge with particles |
| `src/components/investigation/` | Replay scrubber, node panel, findings, decision panel |
| `src/components/ui/` | shadcn/ui components (plus Magic UI's number ticker) |
