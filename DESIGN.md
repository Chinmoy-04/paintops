---
world: shop-floor marking (own world, Phase 3)
mode: operate
---

# PaintOps design system

Recorded from the Phase 3 build of `web/`. The tokens live in `web/src/index.css`; this
file says what they mean and how to use them.

## World

The paint shop floor at night: a charcoal epoxy ground with painted floor markings.
Colour is floor-marking paint, so it only ever means **state**, never decoration. One dark
theme; there is no light mode (the control room runs on a desk monitor in a dim room).

Signature moves:

- **Taped corners** (`.tape`): two L-shaped tape marks on opposite corners of a zone, the
  way floor tape marks where a cart belongs. Yellow marks the thing that needs a human (a
  waiting review node, a booth with open reviews, the "Need review" figure). Foreground
  coloured marks show the selected node.
- **Lanes**: graph edges are floor lanes. Unwalked lanes are faint paint, walked lanes
  are solid green, and the lane in use right now marches its dashes and carries blue
  particles. Conditional lanes not yet taken are dotted.

## Colour

| Token | Value | Job |
|---|---|---|
| `--background` | `oklch(0.205 0.008 245)` | Epoxy floor (page ground) |
| `--card` | `oklch(0.235 0.009 245)` | Zones, panels |
| `--sidebar` | `oklch(0.175 0.01 250)` | Second neutral layer: nav, scrubber |
| `--foreground` | `oklch(0.95 0.006 95)` | Line-paint white text |
| `--muted-foreground` | `oklch(0.74 0.012 245)` | Secondary text (7.8:1 on the ground) |
| `--primary`, `--st-wait` | `oklch(0.84 0.16 88)` | Safety yellow: needs a human; the primary action |
| `--st-run` | `oklch(0.72 0.13 240)` | Running, live, particles |
| `--st-ok` | `oklch(0.75 0.15 150)` | Done, approved, walked lanes |
| `--st-fail`, `--destructive` | `oklch(0.68 0.19 27)` | Failed, rejected, high severity |
| `--st-idle` | `oklch(0.52 0.012 245)` | Not reached, unknown |
| `--lane` | foreground at 22% | Unwalked lanes, line dividers |

Rules:

- State is never colour alone: every status badge has an icon and a word
  (`web/src/components/status.tsx`).
- Yellow is reserved for "a human is needed" and the primary button. Nothing decorative
  is yellow.
- Selection, the caret, focus rings and scrollbars use the palette (`index.css`).

## Type

- Geist Variable (shipped with the shadcn template) for everything; one family.
- System monospace (`--font-mono`) only for identifiers: booth ids, node ids, event and
  ticket ids, JSON payloads.
- Numbers in tables, stats, and the scrubber use tabular figures (`.tabular`).
- Fixed rem scale: page title `text-xl`, section titles `text-sm font-semibold`, body
  `text-sm`, metadata `text-xs`.

## Shape and space

- One radius scale: `--radius: 0.3rem` (shadcn's `rounded-sm` is used for zones,
  badges, tables). Square-ish, industrial.
- Groups use a 1 px border, not shadows; only graph zones carry a small offset shadow so
  they sit above the canvas.
- Page padding `px-5 lg:px-8`, sections separated by `gap-8`.

## Motion

- State changes only: a running node pulses (`.run-pulse`), the active lane marches
  (`.lane-active`) and carries particles, new feed rows slide in (200 ms ease-out), stat
  numbers tick when they change (Magic UI `NumberTicker`; its start value stays fixed,
  because it writes the number into the DOM itself).
- `prefers-reduced-motion: reduce` turns off the pulse, the lane march, and the particles.

## Components

shadcn/ui (`base-nova` style, Base UI primitives) in `web/src/components/ui/`, used with
their own variants. Icons: `lucide-react`, the icon library shadcn installs, one family.
