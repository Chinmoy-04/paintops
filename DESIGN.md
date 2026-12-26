---
world: one paint shop, daylit in production and dark while agents investigate (own world, UI phase U1)
mode: home = experience, app pages = operate
---

# PaintOps design system

One 3D paint shop runs behind the whole site. The visitor follows one car through it on Home; every app
page is a place in the same building. Values live in `web/src/index.css`; the 3D scene reads the same
tokens through `web/src/lib/three-colors.ts`. **No page defines its own colour, type or motion values.**

The first look (magenta to violet) was rejected by the user: it "screams of AI". The current default is **petrol to
copper**; eight other themes can be chosen in the menu (`lib/look.ts`). The display face is Anybody.

## Colour: one job each

| Colour | Tokens | Its one job |
|---|---|---|
| Signature paint, petrol to copper | `--paint` (text on dark), `--paint-ink` (text on light), `--paint-face`, `--paint-flop`, `--paint-glow` | PaintOps itself: the car, page titles, page transition, menu, "next stop", the "after" value in a chart |
| Cyan | `--st-run` | Agents at work: X-ray, running steps, live data |
| Yellow | `--st-wait`, `--primary` | A person is needed, and the main action button |
| Green / red | `--st-ok`, `--st-fail` | Approved or healthy / failed or rejected, always with an icon and a word |
| Pale hall or near-black, and its ink | `--background`, `--card`, `--foreground` | Ground, panels, text; the values follow the tone |

- State is never colour alone (`web/src/components/status.tsx`). Severity has a shape too: circle, triangle, diamond, octagon.
- **Mark the exception, not the rule:** in the plant only booths that need attention have a colour. Outside normal is red, a person needed is yellow.
- A value against normal is always the same scale (`components/plant/Scale.tsx`): grey band = normal, thin line = usual, marker = now.
- No gradient text. Titles use `--paint` flat. The paint gradient is for areas: transition, menu, next stop.
- Vivid colour goes into light, paint, headings, charts and state. Long text and tables sit on `.panel`.
- Text contrast is at least 4.5:1, also over the 3D scene: `.work-scrim` and `.story-haze` do that.

## Two tones, one meaning

**Daylight is production. Dark means agents are investigating.** Never mix them on one screen: dark blocks on a light
scene, or the other way round, look broken.

- `data-tone="light"` or `"dark"` on a container switches every token. Text always has the tone of the scene behind it.
- Home: chapters 1, 2 and 5 to 9 are light; 3 and 4 (X-ray, waiting for a person) are dark (`LIT` in `stations.ts`).
- App pages: light, except Workflows and the Knowledge graph, which show the X-ray (`toneOf` in `App.tsx`). An investigation
  is dark while its agents work or wait for a person, and daylit as soon as it is decided (`useTone`, `caseLit`).
- The 3D hall has the same switch (`day` in `stations.ts`): background, fog, floor and light move together. The colour
  of the lit hall on screen is `--day-hall`; measure it again if the light in the scene changes.
- Nothing in the 3D scene appears or disappears in sight: it comes out of the haze, or was there before the camera turned.
- One fixed haze (`.story-haze`) in the hall's own colour sits behind the story's text. No section has its own ground.
- Between chapters the old text fades out before the new text fades in, and tone, light and haze change in the gap
  (`place()` in `Home.tsx`).

## Words

- The real term is always shown. The first time on a page a few plain words stand beside it, and `<Term>` (dotted underline)
  explains it on hover, focus or tap. All explanations are in `web/src/content/terms.ts`, checked against the code.
- Plain first: one sentence says what is happening and why, then the readings, then everything else on request.
- One yellow button at a time. A choice says what it will do before it is clicked.
- **A page that explains how something works starts with the question it answers**, in plain words, and lets the reader pick a case
  ("Has this happened before?", "What can happen to a report?", "Did it matter?"). The full view is one click away.
- What a run shows comes from its stored steps only (`lib/case.ts`), never from a script of our own.

## Type

- **Display:** Anybody Variable, stretched to 125 %, weight 750 (`.display`). Page titles, story headings,
  the wordmark and the "next stop" name. Nothing else.
- **Text:** Geist Variable.
- **Mono:** system monospace, only for identifiers and code (booths, tickets, nodes, JSON).
- Numbers in tables, stats and charts use `.tabular`.
- **Three sizes in a panel:** its title (1.125rem), what it says (1rem), the details (0.875rem). Inside a panel, difference comes
  from tone and weight, not from a fourth size.
- **Text to read is page text, never drawn in the 3D picture:** the picture is rendered below the screen's resolution. The world
  only keeps such text in place (`.results`, `.booth-buttons`).

## Shape

- `--radius: 0.75rem`. Buttons and tabs are full pills; panels use `rounded-lg`, small marks `rounded-sm`.
- `.panel`: solid card, 1 px border, a lit upper edge, a soft shadow below. Panels are not nested.
- `.flagged`: a ring round the one thing that needs a person (yellow), or that is selected (white, via
  `--flag-color`).

## Every page has the same parts

1. A lit header scene: the page's place in the 3D world (`PLACES` in `web/src/world/stations.ts`).
2. The title in the display face and the signature colour (`PageHeader`).
3. Panels on the dimmed scene.
4. The same ending: one "Next stop" link (`NextStop`, order in `web/src/lib/nav.ts`).
5. A title of its own in the browser's tab (`pageTitle`), and one `ErrorNote` when data is missing: what happened, and *Try again*.
   A wait of more than a few seconds says why.

## Motion: three movements

| Movement | Meaning | Where |
|---|---|---|
| Sweep | light passes over a surface | the light bar that follows the pointer, menus, rows (`--curve-sweep`) |
| Spray | colour fills in | headings painted on word by word, the page transition, chart bars (`--curve-paint`) |
| X-ray | solid becomes lines | whenever agents investigate; it turns solid again when a person approves |

GSAP and Lenis drive Home's scroll, Motion the app's panels and lists. No property is animated by two
libraries. `prefers-reduced-motion` gives still pictures, no pinning, no reveals and no transition.

## The 3D world

- `stations.ts` holds the whole story as numbers: the same scroll position always gives the same picture.
- Tiers (`tier.ts`): high, medium, low, still. Chosen from the device, only ever lowered. `?tier=low` forces one.
- **Pace** (`pacer` in `tier.ts`): at most 60 pictures a second on any screen, 30 after a second and a half without input. Every
  picture is asked for through `invalidate()` in `World.tsx`; never start a loop of your own.
- When frames stay late, the resolution goes down 15 % first, then a tier's effects, then the resolution again (`lowerQuality`).
- Behind app pages it draws until the camera has arrived, then stops. The control room's plant moves while it is on screen.
- Files in `public/` are addressed with `asset()` (`lib/asset.ts`): the hash in the address lets browsers keep them for good.
- **The booth is a new installation:** white panels, glowing filter ceiling, pale polished floor, satin light-grey
  steel, neutral white light. No stains, rust or dark metal. The signature paint appears only on the cars, the low light
  strip, the lane lines and a hint in the light.
- Models come from `web/scripts/models/blender/`; their points carry colour and baked shading. Cars are bare
  bodies; only the one beside the results is finished, with glass, lamps and wheels.
- Surfaces carry one procedural texture each (`surface.ts`): normal, roughness and cavity in a single lookup, laid on
  by world position. Never add a flat, even-coloured surface; use `surface()` in `build.ts`.
- Effects have a physical place: caustics come from the water pit under the grating, light scatters through robot
  covers and filter cloth (not through paint), rim light is the coloured wall behind the car.
- ACES filmic tone mapping. Bloom only for lamps (above 1.0), so inspection lights stay crisp.
- Defects are shapes in the paint (`peel`, `crater`, `dust`, `run`, `shade`), never pictures laid on top.
- X-ray: solid breaks into points, points settle on lines. One number (`xray`) drives it, both ways.
- Focus is soft only in the first two chapters; behind app pages everything is sharp.
- The car changes along the line as in a real shop: bare metal, primer, matt colour, wet clearcoat.

- **One event per chapter on Home**, driven by the scroll and nothing else, so it also runs backwards.
- Lettering in the scene only where it belongs to an object (a bar's value, a layer's name), one name at a time. No numbered
  marks. The page always says the same in real text.
- **A lit way** (Knowledge graph, Workflows): cyan is the way the agents take, drawn link by link; the signature paint marks where it
  ends. Everything not on the way stays thin and grey.
- Pages may draw over the world: it calls `world.over` with its camera in every frame (`components/kg/PlantTrail.tsx`).
- In charts "before" is dark grey and "after" is the signature paint: copper light bars in the scene.
- The loading screen paints the car: ink, primer, then the theme's paint under a lamp. The lamp stands where the real progress
  stands; never add a bar or a spinner beside it.
- The opening is drawn in petrol ink on the pale hall, then becomes solid. The X-ray uses the same lines as cyan light in the
  dark; keep the two apart: ink means a plan, light means agents at work.

## Components

shadcn/ui (`base-nova`, Base UI primitives) in `web/src/components/ui/`, restyled through tokens and their
own variants. Icons: `lucide-react` only.
