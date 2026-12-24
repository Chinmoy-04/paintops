# PaintOps UI overhaul: progress log

The running record of the UI phases. Read it together with [`UI_PLAN.md`](UI_PLAN.md) at the
start of every UI chat. The last commit of each phase updates this file: status, what was
built, decisions, measurements, known gaps, and "Next phase: start here".

## Status

| Phase | Name | Status | PR |
|---|---|---|---|
| U1 | The new look, everywhere | done, waiting for merge | [33](https://github.com/Chinmoy-04/paintops/pull/33) |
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

- 2026-12-24, U1: **look A chosen** from three stills ([`ui/look-test.webp`](ui/look-test.webp)): magenta to
  violet paint with the Anybody display face. The user was away and had asked for no questions, so Claude
  chose; reasons are in [`DESIGN.md`](../DESIGN.md). To change it: the `--paint*` and `--font-display`
  values in `web/src/index.css`, then `npm run stills`.
- 2026-12-24, U1: **WebGPU stays.** `WebGPURenderer` works in Fiber 9.8.2 (async `gl` prop) and falls back to
  WebGL 2 by itself. drei is not used in the shared world. The old 3D floor keeps its own WebGL canvas until U6.
- 2026-12-24, U1: portrait screens below 1024 px use the phone composition (text under the picture); text
  beside the picture was unreadable at 768 px.
- 2026-12-24, U1: steps 2 to 5 landed as one commit, not four: they share the tokens, the shell and the world,
  and the halves did not work alone.

- 2026-12-24, U1 review: **the user rejected magenta to violet** ("this purple pinkish color screams of AI") and asked
  for options to choose from. Five are in `web/src/index.css` as `data-look` blocks, switched with `?look=copper`,
  `racing`, `titanium`, `petrol` or `red` (a small picker appears). **The user keeps all of them for now**
  and will choose later; it does not block U1 or U2. Then: move its values
  into `:root`, delete the other blocks, `LookPicker.tsx`, the `data-look` lines in `main.tsx` and `WorldLayer.tsx`,
  update the favicon and `DESIGN.md`, and run `npm run stills`.
- 2026-12-24, U1 review: **part of U3 moved into U1 at the user's request:** procedural noise, normal and roughness
  maps, ambient occlusion, soft directional shadows, subsurface scattering, planar reflection that follows the
  roughness map, water caustics, Fresnel rim light, light bloom and ACES tone mapping.

- 2026-12-24, U1 review, second round, at the user's request: the **booth looks new** (white, bright, clean; it was dark
  and stained), and the **robot arm no longer cuts through its pillar**. The arm now works elbow-up (`world/robot.ts`);
  `tests/robot.test.ts` poses the real model through its whole stroke and fails if it comes within 3 cm of the pillar.
  The older sims keep their elbow-down arm (`armAngles` has a new optional argument).

- 2026-12-24, U1 review, third round. The user: "the transitions when you scroll don't look good because the background
  is now light and text background is quite dark". Dark text blocks slid over a white booth. Now **the whole site has two
  tones with one meaning** (daylight = production, dark = agents investigating); rules in [`DESIGN.md`](../DESIGN.md).
  **Petrol to copper is the default** (Claude's pick; the user may change it later); the stills, favicon and
  pictures in `ui/` are regenerated. The user then asked to see others: eight
  alternatives stay behind `?look=` for now (`gulf`, `cobalt`, `graphite`, `sand`, `copper`, `racing`, `titanium`, `red`).
- The world draws one hidden frame with everything visible before it appears (`showAll` in `build.ts`). Without it the
  first scroll froze for up to 0.9 s, because each new area compiled its shaders on sight. New parts need nothing extra.

## U1: what was built

- **The world** (`web/src/world/`): `stations.ts` (the story and the page places as numbers, tested),
  `tier.ts` (quality tiers, tested), `store.ts` (what pages tell the world), `paint.ts` (car paint, light
  strips, X-ray mask), `build.ts` (booth, robots, line, tunnel, rework bay, nine booths), `World.tsx` (the
  canvas), `WorldLayer.tsx` (still first, then live). Robot motion uses `sims/booth/kin.js`.
- **Beyond the plan's "first version":** a simple X-ray (solid dissolves to lines) and first camera work for
  all nine chapters are already in; U3 and U4 refine them.
- **Home** (`pages/Home.tsx`, text in `content/story.ts`), `#/demo` opens its last chapter, the control room
  moved to `#/control`, `#/investigations/<id>` is unchanged.
- **Shell:** round menu, three menu groups, paint transition, "Next stop" on every page (`lib/nav.ts`).
- **All nine app pages** restyled through tokens, `.panel` and `.flagged`; layouts unchanged.
- **Tools:** `npm test` (also in CI), `npm run stills`, `scripts/shoot.mjs`, `scripts/contrast.mjs`.
- Before and after: [`ui/before.webp`](ui/before.webp), [`ui/u1-pages.webp`](ui/u1-pages.webp),
  [`ui/u1-story.webp`](ui/u1-story.webp), [`ui/u1-phone.webp`](ui/u1-phone.webp).

- **Rendering, second pass** (`web/src/world/surface.ts` and its users):

| Technique | Where | Tiers |
|---|---|---|
| Procedural noise, normal, roughness and cavity map | floor, walls, steel, robots, primer | all |
| Contact shadow under the cars and in the booth corner | floor | all |
| Water caustics | pit under the grating; faint on walls and sills | all |
| Subsurface scattering | robot covers (three's material), filter cloth (approximation) | all |
| Fresnel rim light | car, robots | all |
| ACES filmic tone mapping | whole picture | all |
| Planar reflection, blurred by the roughness map | floor | high, medium |
| Directional light with a soft shadow | booth | high (12 samples), medium (5) |
| Bloom | lamps only | high, medium |
| Screen-space ambient occlusion (GTAO, half resolution) | whole picture | high |

## U1: measurements

After the review rounds, frame rate cap off (`UNCAPPED=1 JOBS=1`), dev build, RTX 5060 laptop, five chapters:
high 4.3 to 7.0 ms (2520x1575 pixels), medium 3.2 to 4.1 ms, low 0.5 to 0.7 ms. The
table below is from the first pass.

Scrolling the whole story in 14 s, first pass / second pass, 165 Hz: median 7.3 / 6.9 ms on high, 6.0 ms on medium and
low; 99th percentile 24 / 21 ms on high, 18 / 16 on medium; worst frame 131 / 29 ms on high, 25 / 21 on medium. Scene
visible after 3.6 s in a fresh browser; the still covers that time.

Contrast in the default colour, against the darkest and the brightest pixels behind each line: 0 misses at 1440x900
(726 lines), 390x844 (397) and 768x1024 (643). The eight alternatives were measured at 1440x900 only.
Pictures: [`ui/colour-options.webp`](ui/colour-options.webp).

Production build, headless Chrome, RTX 5060 laptop, 165 Hz display.

| | High (1440x900) | Medium (1440x900) | Low (390x844) |
|---|---|---|---|
| Frame time, median / 95th percentile | 6.1 / 6.9 ms | 6.1 / 6.7 ms | 6.1 / 6.4 ms |
| Draw calls, most | 214 | 214 | 82 |
| Triangles, most | 698,000 | 698,000 | 130,000 |

- 6.1 ms is the display's own limit, so these say "fast enough here", not how much is left.
- First load, compressed: 1.1 MB in total (code 779 KB, models 152 KB, first still 64 to 87 KB). Limits: 6 and 3 MB.
- First text: 0.13 to 0.76 s from a local server.
- Memory: 100 geometries and 34 textures after each of four tours of all pages; no growth.
- Behind a resting work page the world draws 0 frames.
- Text contrast, measured over the live 3D picture (`scripts/contrast.mjs`): all 1,763 lines of text pass 4.5:1 (3:1 if large)
  at 1440x900 (727), 768x1024 (643) and 390x844 (393).
- Checked by script in the browser: scenario, live graph, revise, approve, ticket, next stop; menu by keyboard; reload in the
  middle of the story; reduced motion; WebGL off; API stopped; old 3D floor and Demo view. Python suite: 210 passed, 2 skipped.

## Known gaps

- **Not tried on a real phone or a weak laptop.** The low tier ran on this laptop's GPU at phone size.
- `THREE.Clock` deprecation warning in the console: it comes from Fiber 9.8.2, not from our code.
- The draw calls on high and medium pass the skill's guide value of 160 in chapters 2 and 8. U2 merges meshes.
- Offline, the Demo explains that the API is not running; the recorded run is U5.
- The car has no glass, wheels or thickness, and the hood in chapter 6 is a simple curved sheet: U2.
- GSAP uses its own free "no charge" licence, not MIT.

## Next phase: start here (U2)

- **You first:** install Blender 5.2 LTS and the KTX tool, then choose a car from the shortlist.
- `build.ts` is one function that builds everything from code. New models replace its parts: the booth layers
  (`walls`, `ceiling`, `lights`, `pipes`, `machines`) must stay separate groups, because chapter 7 moves them.
- **The booth must look new** (user, U1 review): leave out the "paint residue and wear" that the U2 plan lists.
- New models must work in all nine colours: take every colour from the tokens, and check a few with `?look=`.
- The robot works elbow-up; `tests/robot.test.ts` must still pass with the new model.
- `carPaint()` works from world position (where the car is on the line), so a new body needs no UVs for paint.
- Line views for the X-ray come from `EdgesGeometry`; very dense meshes need a simpler copy for that.
- Lights must stay in the scene and be dimmed to 0. Adding or hiding one recompiles every material (seconds).
- `node --test` checks that the camera never passes through the back wall; move the walls, update the test.
- After any visible change to the world: `npm run dev`, then `npm run stills`.
- **Dev servers:** `api-ui` (own database `data/ui_dev.db`) and `web` in `.claude/launch.json`. The old
  `api` entry fails: `data/demo.db` misses a column that a later phase added. It was left as it is.
- `fix/ci-push-retry` (PR 32) was still open on 2026-12-24; U1 does not depend on it.
