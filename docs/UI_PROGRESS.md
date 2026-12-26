# PaintOps UI overhaul: progress log

The running record of the UI phases. Read it together with [`UI_PLAN.md`](UI_PLAN.md) at the
start of every UI chat. The last commit of each phase updates this file: status, what was
built, decisions, measurements, known gaps, and "Next phase: start here".

## Status

| Phase | Name | Status | PR |
|---|---|---|---|
| U1 | The new look, everywhere | merged | [33](https://github.com/Chinmoy-04/paintops/pull/33) |
| U2 | The realistic booth | merged | [34](https://github.com/Chinmoy-04/paintops/pull/34) |
| U3 | Paint, light and air | merged | [35](https://github.com/Chinmoy-04/paintops/pull/35) |
| U4 | The home journey | merged | [36](https://github.com/Chinmoy-04/paintops/pull/36) |
| U5 | Demo and live investigation | merged | [38](https://github.com/Chinmoy-04/paintops/pull/38) |
| U6 | Control room, review and tickets | merged | [39](https://github.com/Chinmoy-04/paintops/pull/39) |
| U7 | Under the hood | merged | [40](https://github.com/Chinmoy-04/paintops/pull/40) |
| U8 | Final polish and release | PR open | [41](https://github.com/Chinmoy-04/paintops/pull/41) |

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

- 2026-12-24, U2: the user chose **"Generic Sport Coupé Car"** (Márcio Meireles / MMC Works, CC BY 4.0) from a
  shortlist of three, and approved the booth and robot from Blender stills before the build.
- 2026-12-24, U2: the car keeps its **true proportions** (4.6 m long, 2.0 m wide). The old shell was stretched to
  kin.js's 1.8 x 1.42 m. The film and speed readouts of the booth close-up still use kin.js's numbers and did not change.
- 2026-12-24, U2: **baked shading is stored in the models' points, not in textures**, so the new models have no UVs and
  no KTX2 files. One material then draws a whole layer of the booth, and nothing extra is downloaded. The plan names UVs
  and KTX2; the paint works from position, so U3 needs them only if it wants painted defect maps.
- 2026-12-24, U2: the old shell, robot and spray gun stay for `sims/booth.html` until U8.

- 2026-12-24, U3: the user chose the **head-on opening shot** from three stills
  ([`ui/u3-opening-options.webp`](ui/u3-opening-options.webp)). The line now starts 0.6 m further back, so the car's nose is
  wet and its rear still matt.
- 2026-12-24, U3: **`vgpu` dropped.** Version 0.7.1 works and is quick (0.37 ms for a full-screen liquid shader at 1440x900,
  the same shader in three 0.55 ms), but every `init()` makes its own GPU device, and handing it three's device failed
  (`device.onObservedLoss is not a function`). Its picture could only lie on top of the page, never on the car, and it adds
  66 KB compressed. The liquid paint is in our own shader instead: swells that slide down the fresh clear and die away.
- 2026-12-24, U3: the high tier draws at 1.5 instead of 1.75 pixels per point, which pays for the new effects.

- 2026-12-25, U4: the user approved three key views (the returning defect, the results as light bars, the booth in layers)
  and chose **copper for the "after" bars**. They rejected numbered marks on the layers: "does not really make sense with the
  numbers everywhere". So the layers leave from the top down in the order of the list, and only the moving one has its name
  in the picture.
- 2026-12-25, U4: "type and 3D overlapping" is done with lettering in the scene (values at the bars, names on the layers) and
  headings over the picture. Headings stay real page text, never hidden behind the car.
- 2026-12-25, U4: fresh references looked at: lusion.co and Apple's AirPods Pro page (one object, one event per screen).
- 2026-12-25, U4 review by the user, three faults, all fixed on the same branch: past cars drove through the standing car in
  "History"; the four decisions were poorly illustrated and their objects (bare boxes) did not match the other models; after
  the decisions the floor was empty for a moment and the tunnel then popped in. New rule from it: **nothing is switched on or
  off in sight**, and every object in the scene comes from the Blender scripts with the booth's own materials.
- 2026-12-25, U4 second review by the user, four faults, fixed on the same branch: an X-ray car stood in front of the barrier; a
  car vanished at the line's end while the camera turned; the last section stood still; the sanded panel looked wrong.
- 2026-12-25, U4 third review by the user: the pool under the grating glowed blue while the X-ray retreated (fixed), and **the
  theme can be chosen from the menu**. This settles the open question from U1: petrol to copper stays the default, and all nine
  colour sets stay for good, so nothing is to be deleted. The `?look=` bar at the bottom is gone.
- 2026-12-25, U4 fourth review by the user: **Home gets a loading screen** (a change to the plan, noted there); a car popped up at
  the line's end between chapters 6 and 7; the car mirrored too many light bars in "The numbers" (wanted: as shiny, less
  mirror); wheels appeared on the middle line in the last section only.
- 2026-12-25, U4 fifth review by the user: the loading screen looked bad. Replaced by a car that is painted as the page loads.
- 2026-12-25, U4 sixth review by the user: the loading screen must run smoother. All shaders are now built in the background, and
  the page is ready in about half the time on a first visit.
- 2026-12-25, agreed with the user: **optimisation becomes the last building step of U8** (five steps, in the plan). Measured before it, on
  the finished site in a maximised Chrome window (RTX 5060 Laptop, Ryzen 7 250, 165 Hz, picture 2538x1238, high): Home uses 100% of the
  graphics card at 73 to 80 W, also at rest, with 108 to 136 frames a second, 7 to 11% of the processor and 0.9 GB of graphics memory.
  Tickets at rest and Home minimised: 0 to 1%, nothing drawn.

- 2026-12-26, U5: **the user asked for no questions during the phase** and will review afterwards. Claude chose, and these can be
  changed: the stills of the four key moments were not shown for approval first; no fresh browser study of reference sites and
  no `build-awwwards-quality-sites` this time; the choices below.
  - A run watched from its start is **shown slower than it ran** (about 16 s for orange peel instead of 1.5), with Pause and Skip ahead.
  - The page is **daylit again after any ending**: green lamp and the car moves on after an approval, red lamp and the car stays
    after a rejection, no lamp when the case is only watched.
  - Demo: **choose first, then one yellow button**, instead of four yellow buttons. Orange peel is preselected.
  - A **revision needs a comment** in the interface (the API still accepts one without).
  - The specialists' names and `BOOTH-03` stay as they are; plain words stand beside them.
  - The recorded runs are made in demo mode (scripted agents, real tools and rules), not with the real model.

- 2026-12-26, U5 review by the user: **a Demo scenario with a photo** was asked for and added (`booth06_photo`). The other choices
  above were accepted, except that the user asked why the reference study was skipped. There was no good reason: it was in the
  plan and possible.
- 2026-12-26, U5: **the reference study, done after the build**: resolve.ai (incidents), incident.io (investigations) and the
  Heidelberg Materials CCUS Experience (choosing in 3D; its zones did not open in the test, so only the overview was seen).
  Confirmed: evidence and approval on one screen, labelled booths, no intro cards before the choice. Agreed with
  the user and built the same day: each specialist row starts with its conclusion in words; results show as they arrive; the end of
  a case offers the next scenario by name.

- 2026-12-26, U5 second review by the user: **the results chart was not sharp, the Demo had too much text, the evidence panel had too
  many type sizes.** Changed:
  - The chart's words and bars are page text and vector shapes laid over the 3D bars (`Results` in `Home.tsx`, `placeChart()` in
    `World.tsx`); the 3D bars still fly in and hand over. The 3D bars now have the colour of the title.
  - Demo: one line per scenario and one sentence for the chosen one. "What to expect" and the synthetic note are gone (the footer
    says it).
  - Evidence: one grid for all rows, two sizes under the title. The plain words beside a specialist's name are in its explanation
    now, because each row starts with a plain conclusion. Report and severity are one line of facts.

- 2026-12-26, U5 third review by the user: **the case header was cluttered and said things more than once.** The three badges are one
  quiet line, the explanation is on the line under the title, and "approved" and "one ticket" are said once. The photo panel shows
  the other kinds only when the model had doubts. Four new versions of "Look inside the run" were shown; **the user kept the old
  one** and asked for a clearer tab bar: the open tab is now filled (`ui/tabs.tsx`).

- 2026-12-26, U5 fourth review by the user:
  - **The page holds still while a run is shown** (`Steady.tsx`): every sentence, row and fact that is already stored is laid out
    unseen in its place, so the page has its final size from the start. Measured over one recorded run: 13 to 17 movements before,
    none on desktop now, one on a phone (the decision comes above the evidence). A live run settles in its first quarter second in
    demo mode; with a real model a row can still grow once, when its finding arrives.
  - **Findings, Agents and What-if share one row layout** (`investigation/Row.tsx`) and two sizes. Steps is unchanged. Without a model
    the joint cause only repeats the findings, so it is left out there.
  - "Recorded run, synthetic data" above the title is gone; the explanation of "synthetic" is on the line in the sidebar.

- 2026-12-26, U6: **the user asked for the phase to go as far as it can without them** and will review afterwards. Claude chose, and
  these can be changed: no stills were shown for approval first; the choices below.
  - **Only what needs attention is marked.** A normal booth has a small name and nothing on its floor; yellow and red frames mean something.
  - A reading outside normal is **red** with a sign and words; yellow stays for "a person is needed".
  - The **plant in 3D is the first view on wide screens**, the plan below 75rem, without the live world, or by choice. It was 2D first before.
  - The plant's lines **move while they are on screen**, at about 30 frames a second, and rest when the page is scrolled away.
  - "Shift view / Demo" is gone from the top: the scenarios are the last section of the control room, and the Demo page is unchanged.
  - The old 3D floor (`PlantFloor3D.tsx`) and the package `@react-three/drei`, which only it used, are removed. `sims/booth.html` stays until U8.

- 2026-12-26, U6 first review by the user (Booth 7's frame was unclear, the picture and the heading cluttered):
  - **A booth's name hangs on the beam over its exit**, not across the booth. Normal booths show the name only; a sign and words mean something.
  - The label says what is wrong ("filter clogging"), not only that something is ("filter pressure off").
  - The frame is thinner and closer to the booth, without a tint inside; the lettering on the floor is off here, since the labels name the booths.
  - The title stays on one line. The sentence below it says what waits for a person; booths outside normal are in "Needs a look" only.
  - The picture needs 80rem now (75rem before): below that the names lay on the panel.

- 2026-12-26, U6 second review: the user asked for **a smoother way from the control room into a booth**. It is one flight of 2.4 seconds
  without the paint wipe: the page fades, the other booths go into the haze, the camera comes over the booth and then down, and the
  booth's page appears as it arrives (`flightState()` in `stations.ts`, `Flight` in `World.tsx`, `data-flight` in `index.css`). Only one booth is
  drawn in full, so it takes the chosen one's place in mid-flight, at the same place in the picture and with the cars and robots where they
  were (`swap()` in `build.ts`). The way back, and "Booth 2 / Booth 4" on the booth's page, keep the paint wipe.

## U6: what was built

- **Control room** (`pages/ControlRoom.tsx`): one sentence says what waits for a person, one yellow button leads to the most
  urgent case, "Needs a look" lists only the booths with a reason. The plant stands beside it; choosing a booth, there or in the
  list, shows its readings against normal and its cases, waiting ones first. Below: numbers, cases, live steps, photos, test cases.
- **The plant** (`components/plant/Floor.tsx`): real buttons over the nine booths (`placeBooths()`), or the same booths as a plan. Both
  work by keyboard, and focus moves along when a panel replaces the button that was pressed.
- **States on the floor** (`signs` in `stations.ts`, `signsAt()` in `build.ts`): one mesh of nine frames, coloured through its points. A
  step on the live feed lights up its booth once. The other eight booths now have the grating, gantry and pipes, in one merged mesh.
- **Booth close-up** (`#/booths/BOOTH-03`, `pages/Booth.tsx`): the camera flies in from the plant in one move. The line-speed slider drives the
  picture and the numbers from `kin.js` (film build, overlap, cars per hour). Four views, or drag to look round. Primer and
  basecoat booths show their own coat (`u.coat`).
- **States, limits and words** are in `lib/plant.ts`. The API sends no normal values for a booth, and the plan allows no backend
  change: normal is what the synthetic plant produces, the limits are the environment specialist's. `tests/plant.test.ts` reads both from the
  Python files and fails when they change.
- **Review inbox:** the most serious case first, then the longest waiting, each with its reason in plain words (`components/plant/Why.tsx`, from
  `concludes()`), and photos that need a name in the same place.
- **Tickets:** a list to scan and search, and the chosen ticket beside it: why it was opened with readings against normal, who decided,
  the procedures, the full text on request.
- **Severity has a shape** as well as a colour (`SeverityMark`), on every page. Photos show their heatmap on hover or focus.
- Pictures: [`ui/u6-control.webp`](ui/u6-control.webp), [`ui/u6-work.webp`](ui/u6-work.webp), [`ui/u6-phone.webp`](ui/u6-phone.webp).

## U6: measurements

- Same laptop, 1440x900, frame rate cap off, development build: the plant from above 5.1 ms on high and 3.6 ms on medium, the close-up 5.1 ms on
  high. At most 255 draw calls and 1.61 million triangles on high (1.29 million before the phase).
- The control room draws about 25 to 30 frames a second while it is on screen, 0 when it is scrolled away, 0 behind the review inbox.
- Memory on medium: 120 geometries and 28 textures before and after two tours of five pages.
- Text contrast: 0 misses at 1440x900 (975 lines) and 390x844 (667).
- Checked in the browser: flight into a booth, slider, a live run seen from the control room, revise, approve, ticket; reduced motion; WebGL off; API
  stopped; 1024x768 and 768x1024; themes red and sand.
- `npm run lint`, `npm run build`, 41 web tests, 211 Python tests (2 skipped).

## U5: what was built

- **Every page state is read from the run's steps** (`lib/case.ts`, tested): moment, sentence, progress line, readings, likely
  reason. So live, replayed and recorded runs behave the same, and a replay changes the whole page, the booth included.
- **Demo** (`ScenarioList.tsx`): a list and the booths themselves (`BoothButtons`, kept in place by `placeBooths()` in
  `World.tsx`). The camera leans toward the choice, flies into it while the run starts, and changes to the detailed booth
  behind the page transition (`world.dive`, `COVERED_AFTER`).
- **Investigation** (`pages/Investigation.tsx`, `components/case/`): one sentence with its reason, five stages that lead to that
  moment, the evidence as readings against normal, the decision beside it, the outcome. "Look inside the run" holds
  everything the old page had: steps, tool calls, raw values, findings, memory, plan, critic, what-if runs, the full graph.
- **The booth follows the case** (`caseState()` in `stations.ts`): the defect on the car (all five the paint can show), X-ray while
  agents work, "All checks" of a specialist moves the camera to what it looks at, yellow barrier, green or red lamp (`fail`).
- **Explanations** (`content/terms.ts`, `Term.tsx`): 69 terms, by hover, focus or tap. `tests/case.test.ts` fails when the
  backend has a defect, step or tool without one. `<Term id>` and `{id|words}` in text (`Explained`) are ready for U6 and U7.
- **Rows of evidence** (`Evidence.tsx`): first a conclusion (`concludes()` in `lib/case.ts`, built from the tool results; when they do
  not settle it, the finding's own words), then the readings. While a specialist works, its readings appear lookup by lookup, from
  the `tool_log` in its stored steps. With the equipment agent over A2A that log is not in the steps, so its readings come at its end.
- **Onward** (`Outcome.tsx`): "Next: ..." starts the next scenario (`nextScenario()` in `story.ts`), live or recorded.
- **Photo, heatmap, answer** (`Specimen.tsx`), with the label form when the model is not sure.
- **Photo scenario** (`booth06_photo`, booth 6): the report is only a photo (`app/services/photos/`, made by `vision/generate.py`,
  not a training image). The panel shows the photo first and the heatmap and answer when that step comes. The model is over 99% sure, and
  from 95% an existing rule calls the severity high, so a person decides although the booth is normal. Without the vision service
  the person names the defect. The recording holds the pictures and was made with the real vision model.
- **Recorded runs** (`#/recorded/<scenario>`): `scripts/record_runs.py` records all five scenarios and, for orange peel and the photo, every possible
  decision (8 paths each) as real continuations of one saved run. Used when the API is off or read-only, and offered otherwise.
- Pictures: [`ui/u5-demo.webp`](ui/u5-demo.webp), [`ui/u5-phone.webp`](ui/u5-phone.webp), [`ui/u5-more.webp`](ui/u5-more.webp), and the newest rows and endings in [`ui/u5-study.webp`](ui/u5-study.webp).

## U5: measurements

- Frame time, frame rate cap off, development build, same laptop: high 4.2 to 6.7 ms, low 0.8 to 2.5 ms; at most 253 draw calls.
  The booth rests while it waits for a person and after the end; it draws only while a run or a replay is going.
- Memory: 119 geometries and 29 textures on medium before and after a tour with an approval; no growth.
- Text contrast: 0 misses at 1440x900 (1,345 lines) and 390x844 (740), approved, rejected, waiting and label pages included.
- A recorded run is 7 to 15 KB compressed, the one with a photo 74 KB. The page's own code is 389 KB compressed.
- Checked in the browser: live run, revise, reject, approve; recorded run; photo with a sure and an unsure answer; reduced motion;
  WebGL off; API stopped; 768x1024; two other themes. **By keyboard alone, live, from the list to an approved ticket.**
- `npm run lint`, `npm run build`, 32 web tests, 211 Python tests (2 skipped).

## U4: what was built

- **One event per chapter**, each driven by the scroll alone (new numbers in `stations.ts`):

| Chapter | Event | Number |
|---|---|---|
| Opening | a drawing of the booth draws itself while loading, then turns solid | `plan` in `World.tsx`, not scroll |
| The problem | two more bodies come through with the same defect in the same place; a ring for each find | `lap`, `spot` |
| Four investigators | a view of its own for each specialist | `env`, `equip`, `proc`, `hist` |
| The person | the barrier closes only at the person's step | `wait`, `ok` |
| Decisions | a stack of cards; the camera stops at one of four windows, each with an instrument that shows the decision | `WINDOW()`, `log`, `doubt` |
| The numbers | the tunnel opens and its eight light bars lie down as the eight results | `chart` |
| What went wrong | the panel is sanded, resprayed by a robot, and whole again | `mend` |
| How it is built | six layers leave one at a time | `explode`, `layers()` |

- **The four windows** (`blender/aisle.py`): the neighbour booth is now the real booth model with a window wall. Behind it: a
  mechanical switch with the two real routes (monitor, action); an operator panel with the equipment agent's two real tools
  marked valid and a line of prose struck out; a frame that measures a body; a camera over a hood with a gauge that stops
  under 0.9 and a yellow lamp. The switch and the frame run by themselves, the panel and the gauge follow the scroll.
- **History:** the earlier cars stand in a row behind the present one and come one by one, each with the defect ringed in the
  same place. Nothing in that view moves by itself except the robots.
- **No popping:** `u.veil` hides the other lines and booths in the haze (the scene's `fogNode` in `World.tsx`), `u.open`
  dissolves the ceilings on the way up, and the tunnel and the rework bay are there before the camera turns to them. From the
  last window the camera goes along the tunnel and round its exit, so it is always in the picture (tested).
- **The person:** the camera looks at the waiting car over the barrier, and the X-ray of the booth steps back (`u.calm`). The line
  ahead of the story's car is empty until it has left the tunnel (`lead` in `pose()`), in the X-ray too.
- **The last section runs** (`flow`): cars move along all three lines, go in bare or primed and come out painted, and each of
  the other eight booths has robots at work (drawn all at once, `crewAt()`). All nine booths are the same model now. The
  cars are bare bodies on every line and leave into the haze.
- **The repair** (`hoodMat`): one cluster of craters, sanded with soft edges through dull clearcoat, primer and a little bare
  metal, then a new coat that arrives as droplets.
- **The camera follows its own path** also when the reader scrolls fast: the place in the story lags behind the scroll, and the
  camera only a little behind that (`World.tsx`). Before, a hard flick took it straight through the booth's wall.
- **Loading screen** (`world/loading.ts`, `components/site/Loading.tsx`, `.load` in `index.css`): an ink drawing of the car gets
  its primer as mist and its paint under a lamp that stands where the loading stands, with the percentage behind the car.
  Then the car drives off and draws the screen away; only now does the booth's drawing turn solid (`covered()`) and the title
  get painted. Upright screens show the car from above, and it drives upward. The progress is real: files, building, and shaders
  (three's own progress of `compileAsync`). It ends when the world is ready or cannot run, or with "Skip"; in the last two cases the
  car leaves unfinished. Not for a reload in the middle of the story, `#/demo`, the work pages, reduced motion or `?tier=still`.
  - The car is rendered with Blender from the same model, without perspective, so every front lines up: `node
    scripts/models/loader.mjs` (lines, shape, primer, one paint per theme, read from `index.css`). Run it after a change to the car
    or to a theme's paint. A visit loads four pictures, 0.25 to 0.3 MB.
  - **No shader may be built on demand while the screen is up:** that stops the whole browser, `translate` or not. `compileAsync`
    covers the scene only; the floor's reflection, the shadows, the effects and the light-box room go through `rehearse()` in
    `World.tsx`, which draws once with three's background queue (it uses three's private `_pipelines`: check it when three is
    updated). The reflection is compiled first (`heard()`), and the noise textures are made while the models load (`makeSurfaces()`).
    The screen opens once the graphics card is through with the first frames.
  - Everything moves by `translate` alone: a frame moves one way and its content back (`Cut`), so it needs no main thread.
- **Finished car:** only the story's car in the tunnel chapter has wheels, glass and lamps (`complete` in `pose()`), put on and
  taken off out of sight. Every other car is a bare body.
- **Paint in "The numbers":** when the arches open (`u.studio`), one wide soft light replaces their eight reflections. The
  reflections of lamps are a little weaker and softer everywhere.
- **Themes** (`lib/look.ts`, `ThemePicker.tsx`): in the menu with names, in the sidebar of the work pages as chips. The choice is
  kept in the browser; `?look=red` still shows one without keeping it. The 3D world changes at once: every theme colour in a
  shader is a live value (`v3()` in `paint.ts`), and `retint()` in `build.ts` renews lamps and lettering. The stills exist in the
  default colours only; other themes show them in grey until the live world is there.
- **Phone framing:** a key can carry `phone: {...}`, which replaces the general phone framing. On phones the results are bars
  in the picture and a table below; on wide screens the table is there for screen readers, and visible without the live world.
- **Windows squarer than 1.55 to 1** see as much from side to side as wide ones; a large upright tablet has the results' text
  under the bars.
- **Reload** returns to the same place in the story. The browser's own way often lost it.
- The light-to-dark flash when the live world replaced the still is gone (`covered` in `WorldLayer.tsx`).
- Pictures: [`ui/u4-story.webp`](ui/u4-story.webp), [`ui/u4-phone.webp`](ui/u4-phone.webp),
  [`ui/u4-opening.webp`](ui/u4-opening.webp); after the review [`ui/u4-windows.webp`](ui/u4-windows.webp) and
  [`ui/u4-history-tunnel.webp`](ui/u4-history-tunnel.webp), after the second one
  [`ui/u4-person-repair-plant.webp`](ui/u4-person-repair-plant.webp), themes [`ui/u4-themes.webp`](ui/u4-themes.webp), loading screen [`ui/u4-loading.webp`](ui/u4-loading.webp) (these replace chapters 3 to 6 of the first two).

## U4: measurements

Frame rate cap off, production build, RTX 5060 laptop, eleven moments of the story:

| | High (1440x900, 1.5x) | Medium (1440x900, 1.25x) | Low (390x844, 1.25x) |
|---|---|---|---|
| Frame time, median | 5.1 to 11.2 ms | 2.7 to 6.0 ms | 0.6 to 1.5 ms |
| Frame time, 95th percentile, worst moment | 12.9 ms | 6.9 ms | 2.5 ms |
| Draw calls, most | 238 | 227 | 106 |
| Triangles, most | 1,285,000 | 910,000 | 250,000 |

Medium and low were measured before the lettering was merged into one mesh; high after it.

After the review (same laptop, development build, nine moments): 3.8 to 5.6 ms on high, 2.6 to 3.9 on medium, 0.5 to 1.0 on
low; at most 275 draw calls and 1,530,000 triangles. **First load on high: live after 5.9 to 6.1 s, longest gap 0.92 to 0.95 s,
5.3 MB** (limit 6); low 2.8 s, 0.51 s, 2.1 MB. Text contrast: 0 misses at 1440x900 (894 lines), 768x1024 (819), 390x844 (599).
Every frame of the story was compared with the one before it, in both directions on a wide screen and forward on a phone, to
find sudden jumps. What the last runs still marked was looked at: camera movement, and the approval turning the car solid
(now over twice the scroll).

After the second review: 4.5 to 5.7 ms on high, 2.4 to 4.0 on medium, 0.5 to 1.5 on low; at most 329 draw calls and 1,840,000
triangles (last section). Loading was measured in turn with the version before it, on a laptop that had become slower: 8.8 s
against 8.6 and 8.8 on high, 3.6 against 3.7 and 3.3 on low, so no slower. Contrast: 0 misses at 1440x900 and 390x844.

After the third review: text contrast at 1440x900 has 0 misses in all nine themes (908 lines each; the light green `--st-ok` is a
little darker for it). Loading, in turn with the version before: phones the same (2.8 to 3.0 s); high 0.1 to 0.8 s slower in
five pairs, but the new one always ran first, and the reversed order was too noisy to settle it. 14 web tests, 210 Python tests (2 skipped).

After the sixth review (production build, headless Chrome, 1440x900 on high, before and now): ready after 5.9 s, now 3.2 to 3.5 s on a
first visit; the graphics process stood still for 3.9 s in total and up to 0.81 s at once, now 0.4 s in total, of which
0.27 s at once, about when the car appears: the graphics card waking up. Waking it earlier only made the car appear later. On a second visit 0.5 s in total before, now no gap over 0.05 s. With WebGPU off: not ready within 9 s before, now
5.2 s. Phone size: 2.4 to 2.6 s,
as smooth as before, with the same one pause. The pictures of the story are the same as before in seven places (four on low).
On a first visit the car still takes about 1.2 s to appear.

After the fifth review (before the sixth, production build, headless Chrome): the exit and the phone version run without a gap over 0.12 s once the car is
there. On high the lamp stops for up to 0.8 s at a time while the graphics card prepares shaders (longer when something else uses the card);
it then glides on. Ready after 6.1 and 6.7 s on high, as before; on low, in turn with the version before, not slower. Then a game on the
same laptop made high impossible to compare. Contrast on Home: 0 misses at
1440x900 and 390x844. With the API off, the red error box of the work pages ("Could not load this") has only 1.9 to 2.9:1 on the light
ground; not touched here, it belongs to the phase for error states.

- **First load, fresh browser, high:** live after 5.7 to 5.9 s, longest gap between frames 0.87 s. U3 measured in turn with
  it on the same day: 5.4 to 5.5 s (first run 7.6 s) and 0.49 s. Low: 3.2 s and 0.46 s. Size: 4.6 MB and 1.9 MB.
- Memory: 158 geometries and 67 textures after each of three tours (127 and 48 after the lettering was merged); no growth.
- Text contrast: 0 misses at 1440x900 (873 lines), 768x1024 (787) and 390x844 (565). It does not see lettering inside the 3D.
- Checked in the browser: scenario, live graph, revise, approve, ticket; reload at three depths, three times; jumps with the
  chapter marks; `#/demo` and back; reduced motion; WebGL off; API stopped; 1024x1366; `red` and `graphite`.
- `npm run lint`, `npm run build`, 13 web tests, 210 Python tests (2 skipped).

## U3: what was built

- **Paint** (`carPaint()` in `paint.ts`): flakes that flash when one lines up a lamp with the eye, a pearl tone between the
  two colours, and coats that arrive as droplets and close to a film behind their guns. The clear is liquid at first,
  flows out and dries toward the exit.
- **Defects** in the same surface, each one number in `stations.ts`: `peel`, `crater`, `dust`, `run`, `shade` (another shade
  from the front wheels on). They bend the reflections. Story: peel on the hood (chapter 2), craters and dust on the rework
  hood (chapter 7). Runs and the shade work but no page shows them yet: that is for U5.
- **X-ray:** `xray` alone drives it. Points burst off each surface at the moving edge and settle as dust on the lines.
- **Air** (`air.ts`): mist that leaves each gun where the gun was at that moment, spreads along the body and is drawn down to
  the grating; light shafts and a haze round the guns, added up along each line of sight as far as the nearest surface.
- **Picture:** depth of field on high (`blur`, `focus` in `stations.ts`), colour grading on every tier.
- **Loading:** shaders compile in small steps behind the still (`compileAsync`). Set-ups on one renderer wait for each
  other (`setUps` in `World.tsx`); two at once broke the picture.
- Pictures: [`ui/u3-paint.webp`](ui/u3-paint.webp), [`ui/u3-story.webp`](ui/u3-story.webp).

| Effect | High | Medium | Low |
|---|---|---|---|
| Paint, defects, X-ray points, mist, grading | all, 420 puffs | fewer points, 180 puffs | fewer points, 60 puffs |
| Light shafts and haze | 10 steps | 6 steps | no |
| Depth of field | yes | no | no |

## U3: measurements

Frame rate cap off, production build, RTX 5060 laptop, all nine chapters:

| | High (1440x900, 1.5x) | Medium (1440x900, 1.25x) | Low (390x844, 1.25x) |
|---|---|---|---|
| Frame time, median | 5.0 to 10.8 ms | 2.6 to 5.3 ms | 0.7 to 1.9 ms |
| Frame time, 95th percentile, worst chapter | 13.5 ms | 8.7 ms | 3.4 ms |
| Draw calls, most | 236 | 225 | 88 |
| Triangles, most | 1,283,000 | 909,000 | 240,000 |

- **First load, fresh browser, high:** the live scene appears after 4.4 s, longest freeze 0.5 s (U2: about 5 s). Low: 2.3 s
  and 0.4 s.
- Memory: 114 geometries and 34 textures after each of three tours of the pages; no growth.
- Text contrast: 0 misses at 1440x900 (752 lines), 768x1024 (651) and 390x844 (399).
- Checked in the browser: scenario, live graph, revise, approve, ticket; reduced motion; WebGL off; API stopped; tablet; a
  forced drop from high to low; `red` and `graphite`. 25 moments of the story in two shapes.
- `npm run lint`, `npm run build`, 11 web tests, 210 Python tests (2 skipped).

## U2: what was built

- **`web/scripts/models/blender/`:** `kit.py` (modelling helpers), `booth.py`, `robot.py`, `car.py`, `export.py` (bakes
  and writes), `stills.py` (pictures from Blender). `node scripts/models/world.mjs` builds everything at three detail
  levels in about 20 s; `ONLY=car` builds one model.
- **Booth:** seamed panels, glazed light boxes with tubes, filter cushions in a frame, door, window, supply pipes with
  valve blocks, cable tray, overhead gun on its beam, signs, a real grating over real water.
- **Conveyor:** rails on bolted stands, flanged rollers, a drive chain that moves with the line, proper skids.
- **Robot:** our own six-axis design with a cranked hollow wrist and a rotary atomiser. It moves by the same
  `armPose()`; the test now checks the new model: 18.4 cm clear of its pillar at the closest.
- **Car:** a bare body with thickness, panel gaps and a body frame in the booth; glass, lamps, wheels and cabin join it
  from the inspection tunnel on (`FINISHED` in `build.ts`). The rework bay uses its real hood.
- **Detail:** each tier loads its own level. The low level is always loaded too: it is the far copy, casts the shadows
  and gives the X-ray its lines.
- Ambient occlusion on the high tier is now contact only; at its old strength it left blotches on the white walls.
- Pictures: [`ui/u2-booth.webp`](ui/u2-booth.webp), [`ui/u2-story.webp`](ui/u2-story.webp).

## U2: measurements

Frame rate cap off, dev build, RTX 5060 laptop, seven moments of the story:

| | High (1440x900) | Medium (1440x900) | Low (390x844) |
|---|---|---|---|
| Frame time, median | 3.4 to 6.5 ms | 2.2 to 5.3 ms | 0.4 to 1.1 ms |
| Frame time, 95th percentile, worst | 7.4 ms | 6.2 ms | 2.6 ms |
| Draw calls, most | 213 | 212 | 88 |
| Triangles, most | 1,280,000 | 1,010,000 | 225,000 |
| Models, compressed | 3.7 MB | 2.7 MB | 0.9 MB |

The triangles were counted before the car's lighter levels were last changed; after it, high is the figure above and the
opening shot has 662,000 on medium and 142,000 on low.

- **First load, production build, fresh browser, high tier:** first picture after 2.5 to 3 s, then the page freezes for about
  5 s while the shaders compile; steady after 9 to 11 s. **U1 does the same** (measured side by side: 9.3 and 10.2 s,
  U2 10.6 and 10.8 s). The 3.6 s in U1's notes was only the first picture. The still covers the start, not the freeze.
- First load, compressed: 4.7 MB on high, 1.9 MB on low (limits: 6 and 3 MB).
- Memory: 113 geometries and 35 textures after each of three tours of all pages; no growth.
- Text contrast: 0 misses at 1440x900 (731 lines), 768x1024 (650) and 390x844 (398). The haze on narrow screens starts a
  little higher than in U1, and `contrast.mjs` now waits until the shaders are compiled.
- Checked in the browser: scenario, live graph, revise, approve, next stop; reduced motion; WebGL off; API
  stopped; tablet. Two of the other colours (`red`, `graphite`) were looked at, not all eight.
- `npm run lint`, `npm run build`, 11 web tests, 210 Python tests (2 skipped).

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

## U8: what was built

- **Pace of the 3D** (`pacer` in `tier.ts`, `invalidate()` in `World.tsx`): at most 60 pictures a second on any screen, 30 after 1.5 s without
  input. Every picture goes through this one place; Fiber's own loop would draw as often as the screen refreshes.
- **Quality steps down sooner** (typical frame over 21 ms, before 24) and gives up 15 % of the resolution before any effect (`lowerQuality`).
- **Files:** `scripts/compress.mjs` writes Brotli and gzip copies in the Docker build and nginx sends the right one. `asset()` puts a hash of
  the file in its address, so models, stills and recorded runs are kept by the browser for a year and still change at once. The loading
  screen's progress now uses the real file sizes, not the compressed ones.
- **Smoke test** (`npm run smoke`, CI job "every page in a browser"): eleven pages on a wide screen and a phone, and one case from report to ticket.
- **Errors and waiting:** one box that says what happened, with *Try again*; what was sent and failed has its own title. The first search after
  a server start says why it takes half a minute. Placeholders can be seen on the light ground.
- **Every page has its own title;** share picture, touch icon. `VITE_SITE_URL` (build time) makes the share picture's address complete.
- **Consistency:** "Booth 3" on every page (raw codes only where code is shown), one size for the sentence under a title, larger touch areas for
  the links back, a name for the sliders. On phones the haze of the last chapter goes up with its text, which used to lie on the booths.
- **README** rewritten at the user's request: short, with GIFs, a chart and tables. Its details moved to `HOW_IT_WORKS.md`, `MODELS.md` and
  `RUNNING.md`. New recordings: `demo.gif` and `media/`.
- Pictures: [`ui/u8-pages.webp`](ui/u8-pages.webp), [`ui/u8-phone.webp`](ui/u8-phone.webp).

### U8: decisions

- 2026-12-26, the user approved the removal of: `sims/booth.html` with its sources and models (only `kin.js` stays), `cars.glb`, `prepare.mjs`,
  the unused `number-ticker.tsx`. All are in git history.
- 2026-12-26, the user chose "Booth 3" on the investigation page, a silent GIF for the demo clip, and no public address yet.
- After that the user was away and asked for no more questions. Claude chose: the pictures and texts of the README; ffmpeg instead of
  HyperFrames for the clip, since it is a plain recording of the site.

### U8: measurements

Same laptop (RTX 5060, 165 Hz), production build, picture 2538x1238, high:

| Home | Before | After |
|---|---|---|
| At rest, top | 96 % of the graphics card, 72 W, 100 pictures a second | 21 to 26 %, 37 W, 30 |
| Scrolling through the story | 94 %, 66 W, 116 | 40 to 44 %, 51 W, 60 |
| At rest, last chapter | 99 %, 74 W, 112 | 30 to 35 %, 34 to 42 W, 36 |
| Tickets, at rest | nothing drawn | nothing drawn |

- Compression: everything that can be compressed is 10.5 MB, 5.2 with gzip, 4.6 with Brotli. The main script 1,250 to 344 KB, the car on high 1,259 to 850 KB.
- Phone on 1.6 Mbit/s: text after 2.7 s, *Skip* after 5.8 s, story open after 13.3 s.
- With 24 ms of extra work in every frame, quality went down in the planned order to the lowest step, without an error.
- Contrast: 0 misses at 1440x900 (1,111 lines), 768x1024 (926), 390x844 (686). Memory: 121 geometries and 41 textures after each of three tours.
- Web tests 59, Python 211 passed and 2 skipped, smoke 23 of 23, also against the Docker images.

## U7: what was built

- **Knowledge graph** (`pages/KnowledgeGraph.tsx`): asks "Has this happened before?" for one defect in one booth. The answer is the
  number of old reports and why each is linked. Beside it the trail runs through the real plant at night (`components/kg/PlantTrail.tsx`,
  `lib/trail.ts`): the start is lit in cyan, the booth of the incident in the paint colour. Drag or arrow keys turn the plant. "All links"
  is a 3D model of anything in the graph, one or two steps far; "List" says the same as sentences. Phones, and browsers
  without the live 3D, read the trail as steps.
- **Workflows** (`pages/Workflows.tsx`, `lib/paths.ts`): choose one of eight things that can happen to a report and its way lights up in the
  real graph. A step shows what it does and its name in the code; a specialist also shows the small graph inside it.
  `tests/paths.test.ts` reads `app/graph/builder.py` and fails when a step or an edge changes.
- **Retrieval** (`components/search/SearchFlow.tsx`): one search as the route of each passage through BM25, vectors, fusion, reranker
  and citation check, shown stage by stage. An example search is already there. All switches and the view of one investigation are kept.
- **Observability** (`components/charts/Columns.tsx`): one sentence first, then run time and model calls for each investigation, with a
  shared pointer; every column opens its investigation. Tokens get a chart only when there are any. Table and links are kept.
- **Compare** (`pages/Compare.tsx`, `lib/compare.ts`): what was changed, "Did it matter?", what is different; what is the same is folded.
- Pictures: [`ui/u7-before-after.webp`](ui/u7-before-after.webp), [`ui/u7-pages.webp`](ui/u7-pages.webp) (every page),
  [`ui/u7-phone.webp`](ui/u7-phone.webp).

### U7: decisions

- 2026-12-26: the first still of the knowledge graph (an abstract ring) was **hard to understand and not striking enough** for the user.
  The plant itself became the map, and the user approved that. The ring stayed as "All links".
- The charts are ported in behaviour, not in code: SubspaceAD's chart folder is about 13,000 lines and needs `@visx`, which is not in the
  plan's list of packages. Growing bars, the shared pointer and the round axis steps are in two small files.
- The knowledge graph moved from the pipes above the booths (plan) to the plant seen from above. Compare looks down on the booths.
- Only booths and reports are placed by data. A batch, a paint and a line have no place of their own in the plant; they hang between.

### U7: measurements

- Knowledge graph while it is turned, dev build, RTX 5060 laptop, high tier: about 9 ms a frame, 237 draw calls. At rest it draws nothing.
- Memory: 121 geometries and 41 textures after each of four tours of all pages; no growth.
- Contrast: 0 misses at 1440x900 (1,131 lines) and 390x844 (708) and 768x1024 (993).
- Checked by script in the browser: scenario, live run, revise, approve, ticket; 1440x900, 768x1024 and 390x844; reduced motion, WebGL off,
  API stopped; the new pages in four colours. Web tests: 57. Python suite: 211 passed, 2 skipped.

## Known gaps

- **U8 was not checked** on a real phone or a weak laptop, with the real model, or by a newcomer. The new CI job first runs on its pull request.
- The chart columns in Observability are 19 px wide on phones; the table below has the same links.

- **U7 was not checked** in Docker, with the real model (so the token chart was not seen with data), on a real phone, or in the five
  other colours. The console still shows Fiber's `THREE.Clock` warning.
- The trails open with fisheye craters for every booth; not every booth has a report about them, and then the page says so.
- In "All links" a name that has no room is hidden until the model is turned or the point is hovered. The list has all names.

- **U6 was not checked** in Docker, against a server that is really read-only, on a real phone, or with a photo that waits for a name
  (its row in the inbox was built but not seen with data).
- The latest reading is one value, while the agents compare the mean of the last hour. Near a limit the two can disagree.
- The close-up always shows the same booth model. Its car, coat, speed and numbers belong to the chosen booth; the defect is not shown there.

- **U5's main test is still open: a newcomer has not tried it.** The plan asks the user to do this, ideally with somebody new.
- U5 was not checked with the real model, in Docker, or against a server that is really read-only (the same path as with the
  API stopped was checked).
- Fisheye and dust only wait for a person after they came back, so with fresh data, and in their recordings, they end without a
  decision. Orange peel is the one that always asks.
- Uneven coverage has no shape in the paint, so the car shows no defect for it.
- Headless Chrome with `UNCAPPED=1` never finishes a view transition and then stops drawing: measure before the approval.

- **Not tried on a real phone or a weak laptop.** The low tier ran on this laptop's GPU at phone size.
- `THREE.Clock` deprecation warning in the console: it comes from Fiber 9.8.2, not from our code.
- Draw calls pass the guide value of 160 in the third and the last chapter, and high passes 1.2 million triangles in the last.
  Frame times are far below the limit.
- A car turns from bare to finished as it passes x = 10.3 m; it is outside the picture or far away when that happens.
- Each drop to a lower tier leaves some textures behind (47, then 64, then 66). It can happen twice per visit at most.
- High loads about 0.4 s later than U3 and has longer gaps while it does, behind the drawing. A profile shows the page's own
  code idle then, so it is probably the graphics driver compiling the new shaders. About 0.6 s of the set-up is the noise
  textures of `surface.ts`; storing them as files would win that back (U8).
- The small notes beside the light bars are about 11 px high on a 1440 px screen; the numbers and labels are larger.
- All frame times are from one fast laptop; a weaker GPU will be lowered to medium by itself.
- GSAP uses its own free "no charge" licence, not MIT.

## After U8

U8 is the last phase of the plan. What is left is for the user: try the site on a real phone, let somebody new try the Demo, and set
`VITE_SITE_URL` when the site goes online.

### Notes from U7

- `lib/use-picture.ts` says whether a page may draw over the live world. The control room has the same logic of its own; they can be joined.
- `components/graph/FlowGraph.tsx` (React Flow) is now used by the investigation page only.

### Notes from U6

- Reuse from U6: `Scale` and `Readings` (a value against normal), `Reasons` and `useCases()` (why a case exists), `SeverityMark`,
  `boothName()`, `defectName()` and `ticketTitle()` for the words.
- `Compare` and `Retrieval` still write `BOOTH-03` and raw defect names in places; the work pages now say "Booth 3" and "Orange peel".
- A page that uses the picture as its main view: a place in `PLACES`, its own `.work-scrim[data-place]` rule, a still (`ONLY=name node
  scripts/stills.mjs`), and `world.shown` or `world.busy` while it has to move.
- What a page adds to the picture goes through `Extra` in `build.ts`.
- New pages belong in the list of `scripts/contrast.mjs`.
- After a change to the graph, the specialists or the scenarios: `python scripts/record_runs.py`, then `npm test`.
- `ONLY=case node scripts/stills.mjs` renders only some stills. `raw` in `shoot.mjs` takes pictures while the camera moves.

### Notes from U5 and before

- **The user's priority for U5 (2026-12-25):** intuitive, correct technical terms, easy to understand, easy to use and
  navigate, and very good looking. The plan's U5 section now has rules and checks for each; read them before the stills.
- A new event: add a number to `CHANNELS` and `BASE`, give it keys, use it in `pose()`. `tests/world.test.ts` checks that each
  event starts from nothing and is complete while its text can be read.
- Text inside the 3D goes on one shared canvas and mesh (`letter()` in `build.ts`), not a material for each word.
- `?plan` holds the opening drawing, for its still.
- A theme colour in the 3D goes through `v3(c.name)`, never `vec3(c.name.r, ...)`; what copies a colour (a light, a canvas) must be
  renewed in `retint()`. Check new things in two or three themes.
- What is not dissolved by the X-ray must not carry its glowing edge (`agentGlow`).
- **Watch the loading time of new shaders:** two calculated noises in one paint material cost a second; the same from a texture
  cost nothing. Merge what shares a material: every mesh and material of its own costs too.
- **The high tier has 0.7 MB left** of its 6 MB. New models should replace or shrink something.
- Something new outside the middle line is hidden by `u.veil` until `plant` rises. Hide a thing only when it is out of the
  picture or fully in the haze; a hidden thing in front still covers what is behind it.
- A part that moves needs its own pivot in Blender (`moving()` in `aisle.py`): compression changes the mesh's own axes.
- `node scripts/stills.mjs` has a list of where each chapter's picture is complete; change it with the keys.


- `stations.ts` has new numbers to direct with: `blur` and `focus` (camera focus), and the five defects.
- The gun's stroke and the mist read `u.phase`, `u.rate`, `u.stroke`; a coat's edge is `coat(gun)` in `paint.ts`.
- A shader that walks along a ray must stay finite where the ray misses the booth: one such pixel turned black areas on.
- Do not call `compileAsync` or render while a set-up is running.

- Change shapes in `web/scripts/models/blender/`, then run `node scripts/models/world.mjs`, then `npm run stills`.
- `web/models-src/` is git-ignored. `car.py` needs `generic_sport_coupe_car/` in it (glTF download from Sketchfab).
- Materials are chosen by name in `build.ts`: `Solid` (colour and metalness in the points), `Paint`, `Glass`, `Lamp`,
  `LampBox`, `Strip`, `FilterCloth`, `Water`, `Tail`.
- `carPaint()` reads the baked shading from the red of the point colour. A mesh without colours comes out black.
- `stripLight()` in `paint.ts` holds the lamps' and light boxes' places as numbers; they must match `booth.py`.
- **The booth must look new** (user, U1 review).
- New models must work in all nine colours: take every colour from the tokens, and check a few with `?look=`.
- Lights must stay in the scene and be dimmed to 0. Adding or hiding one recompiles every material (seconds).
- `node --test` checks that the camera never passes through the back wall; move the walls, update the test.
- **Dev servers:** `api-ui` (own database `data/ui_dev.db`) and `web` in `.claude/launch.json`. The old
  `api` entry fails: `data/demo.db` misses a column that a later phase added. It was left as it is.
