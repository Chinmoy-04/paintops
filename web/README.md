# PaintOps web UI

The site: the story on Home and the app behind it, over one 3D paint shop. It talks to the FastAPI backend over REST and
Server-Sent Events. Rules for its look: [`DESIGN.md`](../DESIGN.md).

```bash
npm install
npm run dev        # http://localhost:5173 (the API's CORS default allows it)
npm run build      # type-check and build into dist/
npm run lint
npm test           # unit tests
npm run smoke      # every page in a real browser, and one case from report to ticket; needs the API and the site
npm run stills     # the pictures shown while the 3D loads or cannot run; after a change to the scene
```

Settings (copy `.env.example` to `.env`): `VITE_API_BASE` (default
`http://localhost:8000`). Anything named `VITE_*` ends up in the browser bundle, so the
API key is not one: the Demo view's scenario buttons call `/api/scenarios/…` on the
page's own origin, and the server in front adds `X-PaintOps-Key`. With `npm run dev`
that is Vite's proxy (`vite.config.ts`; `PAINTOPS_API_KEY` and `PAINTOPS_API_PROXY` from
your shell, defaults `paintops-dev-key` and `http://localhost:8000`); in Docker it is
nginx (`nginx/default.conf.template`).

`VITE_SITE_URL` (optional, at build time) is the address people open the site at, such as `https://paintops.example.com`.
Chats and social sites need it to show the preview picture (`public/share.jpg`).

| Folder | What lives there |
|---|---|
| `src/pages/` | One file for each page |
| `src/world/` | The 3D shop: the story as numbers (`stations.ts`), the scene, quality and pace |
| `src/content/` | The story's text and the explanation of every technical term |
| `src/lib/` | API client and types, live streams, router, and the logic behind the pages |
| `src/components/` | Parts of the pages; `ui/` is shadcn/ui |
| `scripts/` | Screenshots, contrast, smoke test, stills, compression, and `models/` (Blender) |
| `sims/booth/kin.js` | The booth's maths: line speed, film build, robot angles |
