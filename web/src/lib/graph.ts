import type { GraphShape, Step } from "./types"

/** Human labels and one-line jobs for the graph's nodes (Phase 1 graph). */
export const NODE_INFO: Record<string, { label: string; job: string }> = {
  __start__: { label: "Start", job: "An inspection event arrives." },
  __end__: { label: "End", job: "The run is over." },
  intake: { label: "Intake", job: "Validates the event against the schema." },
  classify_defect: { label: "Classify image", job: "The vision model labels the event's image; unsure answers go to a person." },
  label_image: { label: "Label image", job: "Pauses until a person labels the image (labelling queue)." },
  record_no_defect: { label: "Record no defect", job: "Ends a run whose image shows no defect." },
  triage: { label: "Triage", job: "Counts recent defects at the booth (recurrence)." },
  record_invalid: { label: "Record invalid", job: "Ends a run whose event failed validation." },
  recall_memory: { label: "Recall memory", job: "Finds similar past cases and the booth's known issues." },
  plan_investigation: { label: "Plan", job: "Fixed map per defect; may add specialists or a second round, never remove." },
  environment_agent: { label: "Environment", job: "Compares booth telemetry with its baseline." },
  equipment_agent: { label: "Equipment", job: "Checks maintenance history and the booth's defect mix." },
  process_agent: { label: "Process", job: "Finds SOPs and checks the active material batch." },
  history_agent: { label: "History", job: "Recurrence across booths and shifts; similar past cases." },
  synthesise: { label: "Synthesise", job: "Merges findings; severity stays deterministic." },
  critique: { label: "Critic", job: "Challenges the analysis; lowers confidence or sends back once." },
  route_decision: { label: "Route", job: "Deterministic policy: observe, or act." },
  record_observation: { label: "Record observation", job: "Monitor only, no ticket." },
  draft_ticket: { label: "Draft ticket", job: "Writes the maintenance ticket draft." },
  human_review: { label: "Human review", job: "Pauses until a reviewer decides." },
  create_ticket: { label: "Create ticket", job: "Approved: creates exactly one ticket." },
  record_rejection: { label: "Record rejection", job: "Rejected: no ticket." },
  notify: { label: "Notify", job: "Queues a notification in the outbox." },
  // Inside a specialist subgraph.
  agent: { label: "Agent", job: "The model decides which tool to call next." },
  tools: { label: "Tools", job: "Runs the requested tool against the synthetic plant." },
  report: { label: "Report", job: "Turns the evidence into a Finding." },
}

export const nodeLabel = (id: string) => NODE_INFO[id]?.label ?? id.replaceAll("_", " ")
export const isTerminal = (id: string) => id === "__start__" || id === "__end__"
export const SPECIALIST_NODES = ["environment_agent", "equipment_agent", "history_agent", "process_agent"]

const ROW = 92
const COL = 196
const TERMINAL_ROW = 44

/**
 * Top-to-bottom layered layout: drop back edges (the revise loop), then each node's
 * row is its longest distance from __start__. Nodes sharing a row sit side by side.
 */
export function layoutGraph(shape: GraphShape): Map<string, { x: number; y: number }> {
  const out = new Map<string, string[]>()
  for (const n of shape.nodes) out.set(n.id, [])
  // The critic's send-back (Phase 10) loops up to the specialists: a back edge, kept out
  // of the search so it cannot reorder the specialists below the critic.
  const sendBack = (e: { source: string; target: string }) => e.source === "critique" && SPECIALIST_NODES.includes(e.target)
  for (const e of shape.edges) if (e.source !== e.target && !sendBack(e)) out.get(e.source)?.push(e.target)

  // Back edges found by depth-first search (target still on the stack).
  const back = new Set<string>()
  const state = new Map<string, 1 | 2>()
  const visit = (id: string) => {
    state.set(id, 1)
    for (const t of out.get(id) ?? []) {
      if (state.get(t) === 1) back.add(`${id}>${t}`)
      else if (!state.has(t)) visit(t)
    }
    state.set(id, 2)
  }
  visit("__start__")
  for (const n of shape.nodes) if (!state.has(n.id)) visit(n.id)
  for (const e of shape.edges) if (sendBack(e)) back.add(`${e.source}>${e.target}`)

  const rank = new Map<string, number>()
  const rankOf = (id: string, seen = new Set<string>()): number => {
    if (rank.has(id)) return rank.get(id)!
    if (seen.has(id)) return 0
    seen.add(id)
    const parents = shape.edges.filter(
      (e) => e.target === id && e.source !== id && !back.has(`${e.source}>${e.target}`),
    )
    const r = parents.length ? Math.max(...parents.map((p) => rankOf(p.source, seen) + 1)) : 0
    rank.set(id, r)
    return r
  }
  for (const n of shape.nodes) rankOf(n.id)
  // The end node always sits on its own last row.
  const maxRank = Math.max(...[...rank.entries()].filter(([id]) => id !== "__end__").map(([, r]) => r))
  if (rank.has("__end__")) rank.set("__end__", maxRank + 1)

  const rows = new Map<number, string[]>()
  for (const n of shape.nodes) {
    const r = rank.get(n.id) ?? 0
    rows.set(r, [...(rows.get(r) ?? []), n.id])
  }
  // Keep the main path in the middle column: branch-offs (record_*) go to the side.
  const sideways = (id: string) => (id.startsWith("record_") ? 1 : 0)

  const pos = new Map<string, { x: number; y: number }>()
  let y = 0
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    const ids = rows.get(r)!.sort((a, b) => sideways(a) - sideways(b))
    const mainCount = ids.filter((id) => !sideways(id)).length
    ids.forEach((id, i) => {
      const x = sideways(id) ? (mainCount / 2 + 0.5 + (i - mainCount)) * COL + 24 : (i - (mainCount - 1) / 2) * COL
      pos.set(id, { x, y })
    })
    y += ids.every(isTerminal) ? TERMINAL_ROW : ROW
  }
  return pos
}

export type NodeState = "idle" | "running" | "done" | "waiting" | "skipped" | "failed"

export type NodeView = {
  state: NodeState
  visits: number
  /** Steps of this node, including a specialist's inner steps. */
  steps: Step[]
  toolCalls: number
}

export type RunView = {
  nodes: Map<string, NodeView>
  /** Edges walked so far, "source>target". */
  walked: Set<string>
  /** Edges carrying particles right now. */
  active: Set<string>
  live: boolean
  failed: string | null
}

const specialistOf = (step: Step) => (step.namespace ? step.namespace.split(":")[0] : null)

/** The graph as it was after the first `upto` steps (the replay scrubber's position). */
export function deriveRun(shape: GraphShape, steps: Step[], upto = steps.length): RunView {
  const window = steps.slice(0, upto)
  const nodes = new Map<string, NodeView>()
  for (const n of shape.nodes) nodes.set(n.id, { state: "idle", visits: 0, steps: [], toolCalls: 0 })

  const order: string[] = [] // top-level nodes in completion order
  let live = false
  let failed: string | null = null
  let planned: string[] | null = null
  let paused: string | null = null // the node that waits for a person

  for (const step of window) {
    const owner = specialistOf(step) ?? step.node
    const view = nodes.get(owner)
    if (view) view.steps.push(step)
    if (step.kind === "run_started") {
      live = true
      failed = null
      if (!order.length) nodes.get("__start__")!.state = "done"
    } else if (step.kind === "run_finished") {
      live = false
    } else if (step.kind === "run_failed") {
      live = false
      failed = String(step.payload.error ?? "Run failed")
    } else if (step.kind === "interrupt") {
      paused = step.node
    } else if (step.kind === "tool_call" && view) {
      view.toolCalls += 1
    } else if (step.kind === "node" && !step.namespace && view) {
      view.state = "done"
      view.visits += 1
      order.push(step.node)
      if (step.node === paused) paused = null
      if (step.node === "plan_investigation") {
        planned = (step.payload.specialists_planned as string[] | undefined)?.map((s) => `${s}_agent`) ?? null
      }
    }
  }

  // Specialists: running while their inner steps arrive, skipped if not planned.
  for (const id of SPECIALIST_NODES) {
    const view = nodes.get(id)
    if (!view || view.state === "done") continue
    if (planned && !planned.includes(id)) view.state = order.includes("synthesise") ? "skipped" : "idle"
    else if (planned && live) view.state = "running"
  }
  const waiting = paused ? nodes.get(paused) : undefined
  if (waiting) waiting.state = "waiting"
  if (!live && !failed && order.length && ["notify", "record_observation", "record_invalid", "record_no_defect"].includes(order.at(-1)!)) {
    nodes.get("__end__")!.state = "done"
  }

  // An edge is walked when its target completed after its source (in order).
  const walked = new Set<string>()
  const active = new Set<string>()
  const seen: string[] = ["__start__"]
  for (const id of order) {
    const from = [...seen].reverse().find((s) => shape.edges.some((e) => e.source === s && e.target === id))
    if (from) walked.add(`${from}>${id}`)
    seen.push(id)
  }
  if (nodes.get("__end__")!.state === "done") walked.add(`${order.at(-1)}>__end__`)
  if (live) {
    const last = order.at(-1)
    const from = last ? [...walked].find((k) => k.endsWith(`>${last}`)) : undefined
    if (from) active.add(from)
    for (const id of SPECIALIST_NODES) if (nodes.get(id)?.state === "running") active.add(`plan_investigation>${id}`)
  }
  if (waiting) active.add(paused === "label_image" ? "classify_defect>label_image" : "draft_ticket>human_review")
  if (failed) {
    const stuck = SPECIALIST_NODES.filter((id) => nodes.get(id)?.state === "running")
    for (const id of stuck) nodes.get(id)!.state = "failed"
  }
  return { nodes, walked, active, live, failed }
}
