# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences, served by two clearly separate areas of the same app:

- **Shift quality engineer.** Watches the paint shop's investigations during a shift on a
  desk monitor, opens the ones that need attention, reads the specialists' evidence, and
  approves, revises, or rejects each drafted ticket. Needs to scan fast and trust what
  they see.
- **Demo viewer and the builder.** The project's author (learning the stack phase by
  phase) and the people they show it to. They launch a named scenario and watch the
  multi-agent graph work live: specialists running in parallel, tool calls, the pause
  for human review.

## Product Purpose

PaintOps is a synthetic decision-support demo for automotive paint-quality deviations.
An inspection event (a defect at a booth) starts an investigation: a LangGraph graph
triages it, runs environment, equipment, and process specialists in parallel, synthesises
their findings, and either records an observation or drafts a maintenance ticket that
waits for a human. Success: a reviewer can see why a ticket was drafted and decide in
seconds, and a viewer can watch every step of how the agents got there.

## Positioning

The investigation is shown as it happens and can be replayed step by step: every node,
tool call, and checkpoint is stored and streamed, so the graph on screen is the real run,
not an illustration. Routing and severity are deterministic Python; the models only
gather evidence. A human approves every ticket.

## Operating Context

- One synthetic plant (`PLANT-01`), three paint lines, nine booths (primer, base, clear).
- Defect types such as orange_peel, dust_inclusion, fisheye_craters, color_mismatch.
- Booth telemetry: temperature (°C), humidity (%), airflow (m/s), filter differential
  pressure (Pa).
- Demo scenarios: `booth03_orange_peel`, `line02_fisheye`, `booth07_dust`, `booth08_minor`,
  `booth06_photo` (starts from a photo).
- A run takes about ten seconds and produces roughly forty steps.

## Capabilities and Constraints

- FastAPI backend: REST plus Server-Sent Events for live steps; checkpoint history for
  time travel.
- No login or roles (out of scope). Creating work needs the `X-PaintOps-Key` header.
- Everything is synthetic and must be labelled as such; no real plant data.
- Stack for the UI is fixed by the master plan: Vite, React, TypeScript, Tailwind,
  shadcn/ui, `@xyflow/react`, TanStack Query, Motion; the UI plan (`docs/UI_PLAN.md`) added React Three Fiber on
  WebGPU, GSAP and Lenis.

## Brand Commitments

- Name: PaintOps.
- One 3D paint shop behind every page, daylit in production and dark while agents investigate (`DESIGN.md`). It replaced the
  master plan's dark 2D control room; everything also works without the 3D.
- "SYNTHETIC" labelling stays visible wherever tickets or data could be mistaken for real.

## Evidence on Hand

Live data from the seeded synthetic plant and the scenario endpoints. No customers,
testimonials, or metrics exist; none may be invented.

## Product Principles

1. Show the real run: what is on screen is what the graph did, in order.
2. The human decides: the review action is always one obvious step away.
3. Hypotheses, not verdicts: findings are labelled with confidence and evidence.
4. Demo and work are separate: launching scenarios never clutters the engineer's view.
