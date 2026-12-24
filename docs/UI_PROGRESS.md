# PaintOps UI overhaul: progress log

The running record of the UI phases. Read it together with [`UI_PLAN.md`](UI_PLAN.md) at the
start of every UI chat. The last commit of each phase updates this file: status, what was
built, decisions, measurements, known gaps, and "Next phase: start here".

## Status

| Phase | Name | Status | PR |
|---|---|---|---|
| U1 | The new look, everywhere | not started | |
| U2 | The realistic booth | not started | |
| U3 | Paint, light and air | not started | |
| U4 | The home journey | not started | |
| U5 | Demo and live investigation | not started | |
| U6 | Control room, review and tickets | not started | |
| U7 | Under the hood | not started | |
| U8 | Final polish and release | not started | |

## Decisions

- 2026-12-24: plan approved. One 3D world behind the whole site; Blender added; effects scale to
  the device; vibrant and consistent on every page; U1 enlarged so every page has the new look
  from the start; no labs or lesson notes.

## Next phase: start here (U1)

- **Before branching:** `fix/ci-push-retry` (image push retries, Phase 15 marked merged) had no
  pull request on 2026-12-24. It should be merged into `main` first.
- **Start with the look test** (step 1 of U1) and wait for the choice before building further.
- **Not tested yet:** `WebGPURenderer` inside `@react-three/fiber` 9.8.2. The renderer files are in
  the installed `three` 0.187.0 (`three/webgpu`, `three/tsl`, `three/examples/jsm/tsl/display/`).
  The built-in browser pane on this laptop reports a WebGPU adapter.
- **drei helpers** built on old-style shaders may fail with `WebGPURenderer`.
  `web/src/components/plant3d/PlantFloor3D.tsx` uses drei: check it before moving it into the
  shared canvas.
- **Links to update** when the control room moves to `#/control`: `web/src/lib/router.ts` and the
  logo link in `web/src/App.tsx`. `#/investigations/<id>` must not change: the emails use it
  (`app/services/notifications.py`) and `tests/test_api.py` checks it.
- **SubspaceAD source** for the ported components: `D:/SubspaceAD/web/src/components/`, the same
  commit as github.com/Chinmoy-04/Subspacead. It is Next.js, Radix and Motion 14; this app is Vite,
  Base UI and Motion 15.
- **Current sizes** for comparison (`web/dist`, 2026-12-23, uncompressed): main bundle 831 KB,
  3D floor chunk 1,037 KB, `sims/booth.html` 889 KB, all `.glb` files together 462 KB.
- **Dev servers:** `api` and `web` in `.claude/launch.json` (local file, not committed).
