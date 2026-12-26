import type { GraphShape } from "./types"
import { isTerminal, SPECIALIST_NODES } from "./graph.ts"

// The investigation graph as a drawing: where each step stands, and the ways a report can take through it. The nodes and
// edges come from the API; tests/paths.test.ts checks this file against app/graph/builder.py. No DOM here.

/** x in percent of the width, y in rows. The main way runs down the middle; what ends a run early stands to the right. */
export const PLACE: Record<string, [x: number, row: number]> = {
  __start__: [40, -0.75],
  intake: [40, 0],
  classify_defect: [40, 1],
  label_image: [12, 1.5],
  record_invalid: [84, 0.6],
  record_no_defect: [84, 1.6],
  triage: [40, 2.1],
  recall_memory: [40, 3.05],
  plan_investigation: [40, 4],
  environment_agent: [12.5, 5.15],
  equipment_agent: [36, 5.15],
  process_agent: [60, 5.15],
  history_agent: [84, 5.15],
  synthesise: [40, 6.3],
  critique: [40, 7.25],
  route_decision: [40, 8.3],
  record_observation: [84, 8.3],
  draft_ticket: [40, 9.35],
  human_review: [40, 10.3],
  record_rejection: [66, 11.35],
  create_ticket: [40, 11.35],
  notify: [40, 12.35],
  __end__: [40, 13.1],
}
export const ROWS = 14.2

/** The five stages of an investigation page, and the row each one starts at. */
export const STAGES: { label: string; from: number; to: number }[] = [
  { label: "Report", from: -0.45, to: 2.55 },
  { label: "Evidence", from: 2.6, to: 5.7 },
  { label: "Conclusion", from: 5.8, to: 8.75 },
  { label: "Decision", from: 8.85, to: 10.8 },
  { label: "Result", from: 10.9, to: 12.8 },
]

const start = ["__start__", "intake", "classify_defect"]
const work = ["triage", "recall_memory", "plan_investigation", SPECIALIST_NODES, "synthesise", "critique"]
const toPerson = [...start, ...work, "route_decision", "draft_ticket", "human_review"]
type Way = (string | string[])[]

/** What can happen to a report. `end` is the step the story leads to. */
export const WAYS: { id: string; label: string; why: string; end: string; way: Way }[] = [
  { id: "approved", label: "It becomes a ticket", why: "The rule asks for action and a person approves the draft.", end: "create_ticket", way: [...toPerson, "create_ticket", "notify", "__end__"] },
  { id: "rejected", label: "A person says no", why: "The draft is rejected and the reason is stored. No ticket is created.", end: "record_rejection", way: [...toPerson, "record_rejection", "notify", "__end__"] },
  { id: "revise", label: "A person asks for a change", why: "The draft is written again and comes back to the person, at most twice.", end: "draft_ticket", way: [...toPerson, "draft_ticket", "human_review", "create_ticket", "notify", "__end__"] },
  { id: "again", label: "The critic is not convinced", why: "One or more specialists look again, once. Then the run goes on.", end: "critique", way: [...start, ...work, SPECIALIST_NODES, "synthesise", "critique", "route_decision", "draft_ticket", "human_review", "create_ticket", "notify", "__end__"] },
  { id: "monitored", label: "It is only watched", why: "The defect is still rare and not severe, so nobody is asked.", end: "record_observation", way: [...start, ...work, "route_decision", "record_observation", "__end__"] },
  { id: "unsure", label: "The photo is unclear", why: "The vision model is not sure enough, so a person names the defect first.", end: "label_image", way: [...start, "label_image", ...work, "route_decision", "draft_ticket", "human_review", "create_ticket", "notify", "__end__"] },
  { id: "no_defect", label: "The panel is good", why: "The photo shows no defect, so there is nothing to investigate.", end: "record_no_defect", way: [...start, "record_no_defect", "__end__"] },
  { id: "invalid", label: "The report is broken", why: "It fails its first check, and the run ends and says why.", end: "record_invalid", way: [...start, "record_invalid", "__end__"] },
]

/** The edges of a way, "source>target", with the moment each one is reached. A loop's second pass keeps its first moment. */
export function edgesOf(way: Way): Map<string, number> {
  const out = new Map<string, number>()
  const many = (s: string | string[]) => (Array.isArray(s) ? s : [s])
  for (let i = 1; i < way.length; i++) for (const a of many(way[i - 1])) for (const b of many(way[i])) if (!out.has(`${a}>${b}`)) out.set(`${a}>${b}`, i - 1)
  return out
}
export const nodesOf = (way: Way) => new Set(way.flat())

type Box = { x: number; y: number; w: number; h: number }
/** The line of an edge between two boxes given by their middles. Loops go round the side; everything else runs down. */
export function lane(source: string, target: string, box: (id: string) => Box, width: number): string {
  const [a, b] = [box(source), box(target)]
  const n = (v: number) => v.toFixed(1)
  if (source === "critique" && SPECIALIST_NODES.includes(target)) {
    // back up on the left, then along above the specialists
    const [side, over] = [6, b.y - b.h / 2 - 15]
    return `M${n(a.x - a.w / 2)} ${n(a.y)}H${side + 12}Q${side} ${n(a.y)} ${side} ${n(a.y - 12)}V${n(over + 12)}Q${side} ${n(over)} ${side + 12} ${n(over)}H${n(b.x - 30)}Q${n(b.x - 18)} ${n(over)} ${n(b.x - 18)} ${n(b.y - b.h / 2)}`
  }
  if (source === "human_review" && target === "draft_ticket") {
    const side = a.x - a.w / 2 - 30
    return `M${n(a.x - a.w / 2)} ${n(a.y)}C${n(side)} ${n(a.y)} ${n(side)} ${n(b.y)} ${n(b.x - b.w / 2)} ${n(b.y)}`
  }
  if (target === "__end__" && source !== "notify") {
    const side = width - 5
    return `M${n(a.x + a.w / 2)} ${n(a.y)}H${n(side - 8)}Q${n(side)} ${n(a.y)} ${n(side)} ${n(a.y + 8)}V${n(b.y - 8)}Q${n(side)} ${n(b.y)} ${n(side - 8)} ${n(b.y)}H${n(b.x + b.w / 2)}`
  }
  if (Math.abs(a.y - b.y) < 32 && a.x !== b.x) {
    const right = b.x > a.x
    const [x1, x2] = [a.x + (right ? a.w : -a.w) / 2, b.x + (right ? -b.w : b.w) / 2]
    const mid = (x1 + x2) / 2
    return `M${n(x1)} ${n(a.y)}C${n(mid)} ${n(a.y)} ${n(mid)} ${n(b.y)} ${n(x2)} ${n(b.y)}`
  }
  const [y1, y2] = [a.y + a.h / 2, b.y - b.h / 2]
  const mid = (y1 + y2) / 2
  return `M${n(a.x)} ${n(y1)}C${n(a.x)} ${n(mid)} ${n(b.x)} ${n(mid)} ${n(b.x)} ${n(y2)}`
}

/** The edges that are drawn: human_review's own loop is a question asked again, not a way. */
export const drawn = (shape: GraphShape) => shape.edges.filter((e) => e.source !== e.target)
/** A step the backend has gained and this file does not know yet still gets a place, below the others. */
export const placeIn = (shape: GraphShape, id: string): [number, number] => PLACE[id] ?? [84, 10 + shape.nodes.filter((n) => !PLACE[n.id]).findIndex((n) => n.id === id) * 0.9]
export const steps = (shape: GraphShape) => shape.nodes.filter((n) => !isTerminal(n.id))
