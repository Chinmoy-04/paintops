---
world: vivid paint in a dark shop (own world, UI phase U1)
mode: home = experience, app pages = operate
---

# PaintOps design system

One 3D paint shop runs behind the whole site. The visitor follows one car through it on Home; every app
page is a place in the same building. Values live in `web/src/index.css`; the 3D scene reads the same
tokens through `web/src/lib/three-colors.ts`. **No page defines its own colour, type or motion values.**

The look was chosen in U1 from three stills (`docs/ui/look-test.webp`): **A, magenta to violet with the
Anybody display face.** B (violet body, lavender type) was weaker on dark; C (rose) sits too close to the
red that means "failed".

## Colour: one job each

| Colour | Tokens | Its one job |
|---|---|---|
| Signature paint, magenta to violet | `--paint` (text), `--paint-face`, `--paint-flop`, `--paint-glow` | PaintOps itself: the car, page titles, page transition, menu, "next stop", the "after" value in a chart |
| Cyan | `--st-run` | Agents at work: X-ray, running steps, live data |
| Yellow | `--st-wait`, `--primary` | A person is needed, and the main action button |
| Green / red | `--st-ok`, `--st-fail` | Approved or healthy / failed or rejected, always with an icon and a word |
| Warm near-black, soft white | `--background`, `--card`, `--foreground` | Ground, panels, text |

- State is never colour alone (`web/src/components/status.tsx`).
- No gradient text. Titles use `--paint` flat. The paint gradient is for areas: transition, menu, next stop.
- Vivid colour goes into light, paint, headings, charts and state. Long text and tables sit on `.panel`.
- Text contrast is at least 4.5:1, also over the 3D scene: `.work-scrim` and `.story-scrim-*` do that.

## Type

- **Display:** Anybody Variable, stretched to 125 %, weight 750 (`.display`). Page titles, story headings,
  the wordmark and the "next stop" name. Nothing else.
- **Text:** Geist Variable.
- **Mono:** system monospace, only for identifiers and code (booths, tickets, nodes, JSON).
- Numbers in tables, stats and charts use `.tabular`.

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
- Behind app pages it draws until the camera has arrived, then stops.
- **The booth is a new installation:** white panels, glowing filter ceiling, pale polished floor, satin light-grey
  steel, neutral white light. No stains, rust or dark metal. The signature paint appears only on the cars, the low light
  strip, the lane lines and a hint in the light. The hall around the booth stays dark.
- Text beside the booth sits on nearly solid dark with a short fade; a long fade turns the white booth grey.
- Surfaces carry one procedural texture each (`surface.ts`): normal, roughness and cavity in a single lookup, laid on
  by world position. Never add a flat, even-coloured surface; use `surface()` in `build.ts`.
- Effects have a physical place: caustics come from the water pit under the grating, light scatters through robot
  covers and filter cloth (not through paint), rim light is the coloured wall behind the car.
- ACES filmic tone mapping. Bloom only for lamps (above 1.0), so inspection lights stay crisp.
- The car changes along the line as in a real shop: bare metal, primer, matt colour, wet clearcoat.

## Components

shadcn/ui (`base-nova`, Base UI primitives) in `web/src/components/ui/`, restyled through tokens and their
own variants. Icons: `lucide-react` only.
