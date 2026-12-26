# PaintOps UI overhaul: one world, from story to control room

## Context

All phases of `docs/MASTER_PLAN.md` are done. The UI works, but it is a plain dark dashboard. There is no home page, nothing explains the project, and the 3D is confined to one box and a separate page (`sims/booth.html`).

You want an ambitious redesign: a home page that tells the `docs/PORTFOLIO.md` story over a moving 3D background, a much more realistic paint booth, and a smooth path from home to the demo and every other page. It must still be easy to use.

**Your decisions**
- One 3D world runs behind the whole site.
- The booth becomes much more detailed and realistic, with Blender added to the tools.
- I have a free hand on the look.
- Effects scale to the device.
- The whole site is vibrant, and consistent on every page.
- Phase U1 is larger, so the first result already shows the new look everywhere.
- Work is split into phases, one chat each. No labs or lesson notes. `MASTER_PLAN.md` is not used.

**Status:** approved 2026-12-24. Progress is recorded in [`UI_PROGRESS.md`](UI_PROGRESS.md).

## The idea

**The visitor follows one car through the paint shop.** It enters as bare metal, gets painted, shows a defect, is investigated, waits for a person, and leaves finished under inspection lights. The app pages are places in the same building.

**Look: vivid paint in a dark shop**

Dark surroundings make the colours glow. The home page starts in the dark booth and ends in a bright inspection tunnel, but the colours stay the same throughout. Each vivid colour has one job on every page, in both the 3D and the interface:

| Colour | Its one job |
|---|---|
| **Signature paint:** a colour-shift pearl, magenta to violet (starting proposal) | PaintOps itself: the car, large headings, the main visual on each page, page transitions |
| **Electric blue-cyan** | Agents at work: X-ray, running steps, live data |
| **Bright yellow** | A person is needed, and the main action button |
| **Vivid green / red** | Approved or healthy / failed or rejected, always with an icon and a word |
| **Warm near-black and soft white** | Backgrounds, panels, text |

**Rules that keep it consistent**
- One set of colour, type, spacing, light and motion values feeds both the CSS and the 3D scene. No page defines its own.
- Every page has the same parts: a vivid lit header scene, the same heading style, the same panels, the same "next stop" ending.
- Vivid colour goes into light, paint, headings, charts and state. Long text and tables stay on calm, solid panels.
- The same three movements everywhere: *sweep* (light passes over a surface as it appears), *spray* (colour fills in), *X-ray* (solid becomes lines).
- All pages are compared side by side at the end of every phase. Any page that looks like another site is fixed before the PR.

**Changed on 2026-12-24 after the user saw U1:** no magenta or violet; petrol to copper is the default and the user keeps eight
alternatives behind `?look=` to choose from later. The shop is new, white and daylit; it is dark only while agents investigate (`DESIGN.md`, "Two tones"). Surface maps, occlusion, soft shadows, caustics, subsurface scattering,
rim light and ACES tone mapping moved from U3 into U1.

**The signature effect: X-ray.** When the agents investigate, the real car and booth dissolve into a glowing line-and-point view that shows what each agent is looking at: air, nozzle, paint line, past cars. When a person approves, everything turns solid again. It appears on Home, in the Demo and in every live investigation, so visitors learn it once.

### What I studied

I opened these sites in the browser and checked their page structure and downloads. We use ideas only: no copied code, assets or text.

| Site | What I saw | What we do with it |
|---|---|---|
| terminal-industries.com (closest match: industrial software) | A realistic truck turns into wireframe and light points while you scroll, then hands over to normal pages | The X-ray effect, and the handover from story to product |
| oryzo.ai | One object stays centre stage for the whole page, about 60 screens of normal scrolling; text sits either side | One car carries the whole story; long, calm scroll |
| igloo.inc | The model draws itself as lines before turning solid; compressed GPU textures (KTX2) | The loading sequence draws the booth as a blueprint; KTX2 for large textures |
| hubtown.co.in | One light source in a dark reflective scene, thin instrument-style frame | Opening-shot lighting and a fine frame around Home |
| landonorris.com | A see-through helmet over a portrait; two contrasting typefaces | Solid and X-ray views overlapping; one expressive display face |
| explore.ownprimland.com | Camera over a real landscape, headings revealed from a mask | Rise over the plant in chapter 8; heading reveals |
| spykercars.com | Extreme close-ups of paint and metal | Close-up framing in chapters 0 and 1 |
| threeui.com, vgpu.sh, details.so (yours) | Full-screen lit scenes, one striking object on black, restraint | Overall quality bar, shader work, few elements per screen |

**What we avoid:** igloo.inc and hubtown.co.in still showed loaders after 10 to 20 seconds here, and neither uses normal page scrolling. We show readable text at once and keep the real scrollbar.
*Changed on 2026-12-25 (U4 review, agreed with the user):* a visit that starts at the top of Home now has a loading screen: a car is painted at the pace of the real progress, then drives off and draws the screen away. It opens by itself, and "Skip" appears after three seconds. The title comes when it opens (the first version kept it readable, and the user found it looked bad).

### Reused from your SubspaceAD site

It uses Next.js and Radix; PaintOps uses Vite and Base UI. I port the components and restyle them, so the two sites do not look the same.

| SubspaceAD element | Where it goes in PaintOps | Phase |
|---|---|---|
| Header that shrinks to a round magnetic button, with a full-screen circular menu (`site-header`, `magnetic`) | Navigation on Home and Demo | U1 |
| Chapter numbering, masked reveals, closing section (`chapter`, `reveal`, `outro`) | Home chapters | U1 |
| Pinned steps that open as you scroll and can be clicked (`method-stack`) | "Decisions I would defend", with the camera following each step | U4 |
| Measured-against-reference scale (`gauge`) | Before/after results; booth readings against their normal level | U4, U6 |
| Input → residual → overlay panel with a scan line (`specimen-panel`) | Panel photo → heatmap → the model's answer | U5 |
| Images that develop their heatmap on hover (`case-gallery`) | Panel image gallery | U6 |
| Shape-coded marks (`tolerance`) and aligned readings lists | Severity and telemetry, readable without colour | U6 |
| Animated charts (`components/charts`) | Observability | U7 |
| Its fixes for menus inside smooth scroll, and its screenshot script (`shoot.mjs`) | Same problems, already solved | U1 |

### Home page: scroll chapters

All text and numbers come from `PORTFOLIO.md`; nothing is invented. "Synthetic data" stays visible.

| # | Chapter | What the 3D does | Text in front |
|---|---|---|---|
| 0 | Opening | A wet-paint car in a dark booth; light strips sweep over it, robots wake | Name, "Agents that investigate, a person who decides", two buttons: *Watch it work*, *See the story* |
| 1 | The problem | Camera dives to the hood until orange peel is visible in the clearcoat | One defect is noise; the same one returning is not |
| 2 | Four investigators | **X-ray turns on** and shows each one: airflow lights up (environment), a robot nozzle opens (equipment), paint lines glow (process), past cars line up behind (history) | What each specialist checks |
| 3 | The critic and the person | The line stops and a yellow light comes on; after approval the car turns solid and moves again | Critic, Python policy, human approval |
| 4 | Decisions I would defend | Camera passes four booth windows | The four decisions, as a stacked card sequence |
| 5 | The numbers | White inspection tunnel; light bars become the before/after bars | The results table and its caveat |
| 6 | What went wrong | The rework bay: a panel is sanded and resprayed | The three lessons, and the limits |
| 7 | How it is built | The booth separates into layers | The stack, grouped by layer |
| 8 | Your turn | Camera rises over all nine booths | The demo scenarios: **this is the Demo page** |

Home and Demo are one continuous scroll. `#/demo` opens directly at chapter 8, so there is no cut between them.

### Path through the app

Home → Demo → live investigation → review → ticket → how it searched → knowledge graph → observability → control room.

- Each page ends with one clear "next stop" link. It is a suggestion; the menu always works.
- The menu has three groups: **Story** (Home, Demo), **Work** (Control room, Review inbox, Tickets), **Under the hood** (Workflows, Retrieval, Knowledge graph, Observability).

| Page | Place in the world |
|---|---|
| Investigation | Inside the affected booth; each specialist's part lights up as its real step arrives |
| Review inbox, Tickets | The stopped line under the yellow light; the release gate |
| Control room | Above the full plant floor, with live booth states |
| Workflows, Knowledge graph | The pipes and cable trays above the booths |
| Retrieval, Observability, Compare | The archive; the instrument wall; two booths side by side |

## Technical approach

| Area | Choice | Why |
|---|---|---|
| 3D | One persistent React Three Fiber canvas using three.js `WebGPURenderer` and its TSL shaders | Installed three 0.187 already includes reflections, god rays, ambient occlusion, depth of field and temporal anti-aliasing. It falls back to WebGL 2 by itself |
| Scroll | Lenis with GSAP ScrollTrigger; native scroll position drives the camera | Smooth, reversible, and it does not trap the user |
| App animation | Keep Motion for panels and lists | Already used. No property is animated by two libraries |
| `vgpu` | One top-tier effect only (flowing liquid paint), tested in U3 | It is version 0.7 and its shaders need WebGPU. If the test fails, the TSL version stays and `vgpu` is not added |
| Models | Blender 5.2 LTS run by scripts, then the existing `web/scripts/models/prepare.mjs` pipeline; KTX2 for large textures | Repeatable, small files, less graphics memory |
| Booth maths | Reuse `web/sims/booth/kin.js` | Its line speed, film build and robot angles are already checked |

New npm packages: `gsap`, `@gsap/react`, `lenis`, and `vgpu` only if it passes. **No backend changes.**

**Structure**
- `web/src/world/`: canvas, quality tiers, scroll conductor, camera stations, booth, car, effects
- `web/src/pages/Home.tsx` and `web/src/content/story.ts` (the text)
- `App.tsx` renders the canvas once and the pages above it
- `lib/router.ts`: `#/` becomes Home and the control room moves to `#/control`. Existing `#/investigations/…` links, used in the emails, do not change

**Reused as they are:** `deriveRun` in `lib/graph.ts`, the live streams in `lib/sse.ts`, `lib/api.ts`, `lib/three-colors.ts`, `components/read-only.tsx`, and the data and form logic of every page.

**Works without the API.** Home needs no backend. When the API is offline or read-only, the Demo plays a real run saved as JSON, clearly labelled "Recorded run".

**Quality tiers** (chosen at start, lowered automatically when frames are slow)

| Tier | Device | Effects |
|---|---|---|
| High | Gaming laptop | WebGPU, all effects, dense paint mist; target 60 fps |
| Medium | Normal laptop | Bloom and baked shading, fewer particles; target 60 fps |
| Low | Phone | Lighter models, no post-processing, own camera framing; target at least 40 fps |
| Still | No WebGL, or reduced motion | Rendered stills with the complete story |

Loading budget: text is readable before any 3D loads. First 3D scene is at most 6 MB on desktop and 3 MB on phones; the rest loads ahead of the scroll.

## Phases

Every phase ends with something you can open and judge.

### U1. The new look, everywhere · branch `ui/01-new-look`

This phase is deliberately larger. It is built in five steps, each committed and working before the next one starts.

1. **Look test.** Three stills of the opening shot with different signature paints and display type, plus one app page in each look. **You pick one.** It is written into `DESIGN.md` as the rules above.
2. **Foundation.** Test WebGPU with the installed Fiber version first; if it is unstable, stay on WebGL 2 and record the lost effects. Then the persistent canvas, quality tiers, new routes, smooth scroll, and the shared colour, light and motion values.
3. **Opening shot.** The current booth relit with coloured light, a first version of the colour-shift paint on the car, floor reflections, glow, and a light sweep that follows the pointer.
4. **Home page.** All nine chapters with real text, heading reveals, a camera path through the booth, the shrinking round menu, chapter navigation, and the before/after numbers. Chapter 8 already starts the real demo.
5. **Every existing page restyled.** New colours, type, panels, buttons, tables, badges, headers and page transitions across all nine app pages, with the world visible behind them. Layouts stay as they are until U5 to U7.

- **Skills:** `impeccable` (leads the design), `build-awwwards-quality-sites`, `high-end-visual-design`, `design:design-system` (shared values), `shadcn` (restyling components), `lenis`, `light-threejs-backgrounds`, `build-threejs-scroll-worlds`, `design:ux-copy`
- **Done when:** Home scrolls smoothly end to end and leads into a running demo; all pages clearly belong to one vivid site; every old function still works; existing email links open correctly

### U2. The realistic booth · branch `ui/02-booth`
- **You:** install Blender and the free KTX texture tool, then choose and download one car from my licence-checked shortlist
- Booth: panelled walls with seams, glazed light boxes, filter ceiling with frames, floor grating over a water pit, exhaust, doors, windows, pipes, hoses, cable trays, signs. It looks new: no residue or wear (changed after U1 at the user's request)
- Conveyor: chain, rollers, proper skids. Robots: an original unbranded six-axis paint robot with hoses, cover and rotary atomiser, modelled by script
- Car: body with thickness, door gaps and inner structure for the booth; a finished version with glass, lights and wheels for the ending
- Bevels, UVs and baked shading in Blender; three detail levels per model; credits updated (as built: the shading is
  baked into the points, so there are no UVs or textures; see `UI_PROGRESS.md`)
- **Skills:** `teardown:teardown` (machine structure and motion), `build-threejs-scroll-worlds` (material and asset ledgers), `inkworks` (correct mechanisms), `ui-ux-pro-max` (its three.js rules)
- **Done when:** close-ups of car, robot and wall hold up at full screen, and robot motion still matches `kin.js`

### U3. Paint, light and air · branch `ui/03-paint`
- Car paint, building on U1's first version: metallic flakes, pearl, wet clearcoat that settles and dries; primer, base and clear build up where the guns have passed
- Real-looking defects in the surface: orange peel, craters, dust, runs, colour mismatch
- The X-ray effect: solid to lines and points and back, driven by one control
- Paint mist following the guns and airflow, light shafts, floor reflections, depth of field, colour grading
- `vgpu` liquid-paint test: keep or drop (tested: dropped; see `UI_PROGRESS.md`)
- **Skills:** `build-threejs-scroll-worlds`, `light-threejs-backgrounds`, `teardown:teardown`, and the `vgpu` command-line docs
- **Done when:** the opening shot looks striking as a still, and every tier meets its frame target

### U4. The home journey · branch `ui/04-journey`
- Full camera work, lighting and animation for chapters 0 to 7, each with its own composition and a separate phone framing
- Type and 3D overlapping, pinned decision steps, numbers built from light bars, the exploded view, the blueprint loading sequence, chapter navigation
- **Skills:** `build-threejs-scroll-worlds` (leads), `cinematic-scroll-storytelling`, `build-awwwards-quality-sites`, `dataviz` (numbers), `inkworks` (exploded view)
- **Done when:** it plays correctly slow, fast, backwards, after a jump and after a reload, and text is readable in every frame

### U5. Demo and live investigation · branch `ui/05-demo`
- Chapter 8: pick a scenario by clicking its booth or its card; the camera flies in as the run starts
- Investigation page redesigned: the X-ray booth reacting to real steps, the photo → heatmap → answer panel, clearer agent graph, findings, replay control
- Review decision as the big moment: the line restarts on approval; a rejection or revision has its own response
- Recorded run for offline and read-only use
- A fifth scenario that starts from a photo, so the photo panel can be seen in the Demo (*added on 2026-12-26, asked for by the user*)
- **Easy to understand, easy to use, technically correct, very good looking** (*added on 2026-12-25, asked for by the user*). These four weigh as much as the features above:
  1. **Correct terms, explained where they stand.** The real term is always shown (orange peel, filter differential pressure, critic, checkpoint, human in the loop), with a few plain words beside it the first time it appears on a page, and a short explanation on hover, keyboard focus or tap. All explanations live in one file, start from `NODE_INFO` in `lib/graph.ts`, and are checked against the code and docs; U6 and U7 reuse them
  2. **Plain first, detail on request.** One sentence at the top always says what is happening now and why. The summary comes first; tool calls, raw values and the full agent graph are one click away, and nothing the page shows today is lost
  3. **Always clear where you are and what is next.** A short progress line in plain words (for example: report received, evidence gathered, conclusion challenged, your decision, ticket), one main yellow button at a time, and a visible way back to the scenarios. When a person is needed, the evidence and the decision are on screen together, and each choice says what it will do before it is clicked
  4. **Easy to use everywhere.** Everything in the 3D can also be done with a normal button; it works with a keyboard and on a phone; loading, waiting, failed and offline states say what happened and what to do
  5. **Looks as good as Home.** Same colours, type, light and three movements; one strong picture leads each screen, long text stays on calm panels. Movement shows what the agents do and never delays or hides a control
- Before building in depth, the stills show four moments: choosing a scenario, agents at work, the decision, and after approval; each on desktop and phone
- **Skills:** `impeccable`, `build-threejs-scroll-worlds`, `shadcn`, `design:ux-copy`, `design:design-critique` (check of the finished page)
- **Done when:**
  - a newcomer gets from Home to an approved ticket without instructions, live and recorded. The user tries this, ideally with someone who has never seen PaintOps
  - that person can say afterwards what the defect was, what the agents found, and why a person had to decide
  - every technical term on these pages has its explanation, and each explanation is correct
  - the whole path works with the keyboard alone and at 390×844

### U6. Control room, review and tickets · branch `ui/06-control-room`
- Plant floor rebuilt in the shared world: nine detailed booths, live states, fly into any booth
- Booth close-up moves into the app with its line-speed slider and telemetry
- Control room, Review inbox and Tickets redesigned for fast scanning, with readings shown against normal levels
- **Skills:** `impeccable`, `ui-ux-pro-max`, `shadcn`, `teardown:teardown`, `dataviz`
- **Done when:** a quality engineer can find what needs attention at a glance, and the 2D view and keyboard use still work

### U7. Under the hood · branch `ui/07-under-the-hood`
- Workflows, Retrieval, Knowledge graph, Observability and Compare redesigned, each with its place in the world
- Animated charts ported from SubspaceAD, a search that shows its stages, a 3D knowledge graph with a list alternative
- "Next stop" links complete the path
- **Skills:** `impeccable`, `dataviz`, `bklit-ui`, `ui-ux-pro-max`, `shadcn`
- **Done when:** every page has its final layout and every existing function still works

### U8. Final polish and release · branch `ui/08-polish`
- Consistency review of all pages side by side: colour, type, spacing, light and motion
- Performance on each tier, phones, keyboard, contrast, reduced motion, slow networks
- Empty, loading and error states; page title, icon and share image
- Automated smoke test of every page in CI, and long-term caching for models in nginx
- Remove the old `sims/booth.html` and unused code, after asking you
- Update `DESIGN.md`, `PRODUCT.md`, README, `DEMO.md` and the demo GIF
- README short and good-looking, with GIFs, a chart and tables; its details in files of their own (*added on 2026-12-26, asked for by the user*)
- **Optimisation, the last building step**, once every page looks final (*added on 2026-12-25, asked for by the user*). Home keeps a strong laptop's graphics card at 100% on a 165 Hz screen; many devices cannot do that. In this order, each measured before and after:
  1. Home draws at most 60 frames a second, however fast the screen is
  2. About 30 a second while nobody scrolls, moves the mouse or touches, and back to full speed at once, without a visible jerk
  3. Quality steps down sooner (`governor` in `tier.ts`; now only below about 40 frames a second), so a device keeps some headroom instead of running at its limit
  4. The 3D resolution goes down a little before any effect is removed
  5. Brotli for code, styles and 3D models, with gzip for browsers without it. The stock nginx image has no Brotli module, so the files are compressed once in the Docker build and nginx picks the right one. Measured: Home's code 2.9 to 0.7 MB, models on high 4.3 to 2.6 MB
  - **Done when:** on the test laptop the graphics card is well below 100% on Home, at rest far lower still; the story looks the same; the drawing still stops behind work pages and in a hidden window
- **Skills:** `impeccable` (audit and polish), `design:accessibility-review`, `design:design-critique`, `code-review`, `hyperframes` (new demo clip)
- **Done when:** all checks below pass in the Docker build

**Research skills:** in U1, U4 and U5, `build-awwwards-quality-sites` and a short browser study of two or three fresh references for that phase's key view. `reverse-engineer-anything` was used for its method here; its analysis server is not connected, so I inspected the live pages directly. It is only needed again if a technique cannot be understood that way.

**Skills left out on purpose:** `locomotive-scroll` (two scroll engines conflict), `spark-gaussian-splats` (needs a real booth scan), and other style skills, which would pull the design in different directions.

## How each phase runs

1. Start a new chat with: **"Read docs/UI_PLAN.md and docs/UI_PROGRESS.md, then do phase U1."**
2. Check that the previous phase is merged into `main`, then branch from `main`.
3. Load the phase's skills. Show you 2 or 3 stills of the key view **before** building in depth.
4. Build, check, and save before/after screenshots in `docs/ui/`.
5. Update `UI_PROGRESS.md`, open the PR, and stop.

I ask you when a choice is about taste (paint colour, car, opening shot), needs your account or an install, removes something, or changes this plan.

## Checks in every phase

- `npm run lint`, `npm run build`, and `.venv/Scripts/python.exe -m pytest -q`
- Unit tests for scroll and camera logic with Node's built-in test runner
- In the browser: scenario → live graph → revise → approve → ticket, with a clean console
- Sizes 1440×900, 768×1024 and 390×844; reduced motion; WebGL turned off; API stopped
- One contact sheet with every page, checked against the consistency rules
- Text contrast of at least 4.5 to 1, including over the 3D scene
- Measured frame time, download size and draw calls, recorded in `UI_PROGRESS.md`
- No memory growth after moving between all pages repeatedly

## Risks

| Risk | Answer |
|---|---|
| Fiber or its helper library misbehaves with WebGPU | Tested first in U1, with WebGL 2 as fallback. Helpers with old-style shaders are replaced |
| No good free, unbranded car | The car pack already on disk includes full bodies; detail is added in Blender |
| The robot I found on Sketchfab copies a real product and shows its logo | Not used; we model our own |
| Vivid becomes noisy | Each colour has one job, and one strong colour area leads each screen |
| U1 grows too large for one chat | Its five steps are separate commits; if needed, a new chat continues on the same branch from `UI_PROGRESS.md` |
| 3D distracts from work or drains the laptop | Behind work pages it is dimmed and stops drawing when nothing changes |
| Real phones and weak laptops behave differently from emulation | I can only emulate here. You try each phase on your own phone |
