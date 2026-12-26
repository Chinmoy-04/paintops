// Where an investigation stands, in plain words, read from its stored steps alone. The same function serves a live run, a
// replay at any position and a recorded run, so the page never says something the steps do not show. No React here: tests/case.test.ts.
import { TERMS, type TermId } from "../content/terms.ts"
import type { CaseView, Focus, Moment } from "../world/stations.ts"
import type { AgentState, Finding, InvestigationDetail, Step, TicketDraft } from "./types"

export const SPECIALISTS = ["environment", "equipment", "process", "history"] as const
export type SpecialistName = (typeof SPECIALISTS)[number]
export const FOCUS: Record<SpecialistName, Focus> = { environment: "env", equipment: "equip", process: "proc", history: "hist" }

export type SpecialistView = {
  name: SpecialistName
  state: "queued" | "working" | "done" | "failed"
  /** The tool it is using, or used last. */
  tool: string | null
  calls: number
  /** What its lookups have returned so far, before it reports. */
  log: ToolCall[]
  finding: Finding | null
}
type ToolCall = NonNullable<Finding["tool_calls"]>[number]

export type Case = {
  moment: Moment
  /** What the run waits for, if it waits for a person. */
  waitsFor: "decision" | "label" | null
  event: InvestigationDetail["event"]
  /** The report came with a photo, and whether the vision model has looked at it ("failed": the service gave no answer). */
  photo: "new" | "seen" | "failed" | null
  recurrence: number | null
  planned: SpecialistName[]
  specialists: SpecialistView[]
  critique: AgentState["critique"]
  /** The critic has sent specialists back and they are working again. */
  secondRound: boolean
  severity: string | null
  cause: string | null
  route: string | null
  draft: TicketDraft | null
  revisions: number
  reviewer: string | null
  comment: string | null
  ticketId: string | null
  /** The last step that has ended, and whether the run is still going. */
  last: string | null
  running: boolean
  error: string | null
  ending: "approved" | "rejected" | "monitored" | "no_defect" | "invalid" | null
}

const ENDINGS: Record<string, Case["ending"]> = {
  create_ticket: "approved",
  record_rejection: "rejected",
  record_observation: "monitored",
  record_no_defect: "no_defect",
  record_invalid: "invalid",
}
/** What the steps' payloads can hold (the nodes' updates in app/graph/nodes.py, and the run's own events). */
type Payload = Partial<{
  error: string
  tool: string
  tool_log: ToolCall[]
  event: Case["event"] & { image_id?: string | null }
  vision: { error?: string | null }
  recurrence_count: number
  specialists_planned: string[]
  findings: Finding[]
  reviewed_findings: Finding[]
  severity: string
  analysis: { suspected_cause?: string }
  critique: NonNullable<Case["critique"]>
  route: string
  ticket_draft: TicketDraft
  reviewer: string
  review_comment: string
  revision_count: number
  ticket_id: string
}>
const ownerOf = (s: Step) => (s.namespace ? s.namespace.split(":")[0] : s.node).replace(/_agent$/, "") as SpecialistName

export function readCase(steps: Step[], upto = steps.length): Case {
  const c: Case = {
    moment: "report", waitsFor: null, event: null, photo: null, recurrence: null, planned: [], specialists: [], critique: null, secondRound: false, severity: null,
    cause: null, route: null, draft: null, revisions: 0, reviewer: null, comment: null, ticketId: null, last: null, running: false, error: null, ending: null,
  }
  const find = (name: string) => c.specialists.find((s) => s.name === name)
  for (const step of steps.slice(0, upto)) {
    const p = step.payload as Payload
    if (step.kind === "run_started") {
      c.running = true
      c.error = null
    } else if (step.kind === "run_finished") c.running = false
    else if (step.kind === "run_failed") {
      c.running = false
      c.error = String(p.error ?? "The run stopped with an error.")
    } else if (step.kind === "interrupt") c.waitsFor = step.node === "label_image" ? "label" : "decision"
    else if (step.kind === "tool_call") {
      const s = find(ownerOf(step))
      if (s) {
        s.tool = p.tool ?? null
        s.calls++
      }
    }
    // a specialist's lookups: their whole results are in its own "tools" steps
    if (step.kind === "node" && step.namespace && p.tool_log) find(ownerOf(step))?.log.push(...p.tool_log)
    if (step.kind !== "node" || step.namespace) continue
    c.last = step.node
    if (step.node === "label_image" || step.node === "human_review") c.waitsFor = null
    if (p.event) c.event = p.event
    if (p.event?.image_id) c.photo ??= "new"
    if (step.node === "classify_defect" && c.photo) c.photo = p.vision?.error ? "failed" : "seen"
    if (p.recurrence_count !== undefined) c.recurrence = p.recurrence_count
    if (p.specialists_planned) {
      const planned = p.specialists_planned
      c.planned = SPECIALISTS.filter((n) => planned.includes(n))
      c.specialists = c.planned.map((name) => ({ name, state: "working", tool: null, calls: 0, log: [], finding: null }))
    }
    for (const f of p.findings ?? p.reviewed_findings ?? []) {
      const s = find(f.specialist)
      if (s) Object.assign(s, { finding: f, state: f.status === "failed" ? "failed" : "done" })
    }
    if (p.severity) c.severity = p.severity
    if (p.analysis?.suspected_cause) c.cause = p.analysis.suspected_cause
    if (step.node === "synthesise") c.secondRound = false
    if (p.critique) {
      c.critique = p.critique
      const back = Object.keys(p.critique.send_back ?? {})
      c.secondRound = back.length > 0
      for (const s of c.specialists) if (back.includes(s.name)) Object.assign(s, { state: "working", log: [] })
    }
    if (p.route) c.route = p.route
    if (p.ticket_draft) c.draft = p.ticket_draft
    if (step.node === "human_review") {
      c.reviewer = p.reviewer ?? null
      c.comment = p.review_comment || null
      if (p.revision_count !== undefined) c.revisions = p.revision_count
    }
    if (p.ticket_id) c.ticketId = p.ticket_id
    if (ENDINGS[step.node]) c.ending = ENDINGS[step.node]
  }
  c.moment = momentOf(c)
  return c
}

/** The status the API would report at this point of the run (components/status.tsx has its words). */
export const statusOf = (c: Case): string =>
  c.error ? "failed" : (c.ending ?? (c.waitsFor === "decision" ? "awaiting_approval" : c.waitsFor === "label" ? "awaiting_label" : "processing"))

function momentOf(c: Case): Moment {
  if (c.error || c.ending === "invalid") return "failed"
  if (c.ending === "approved" || c.ending === "rejected") return c.ending
  if (c.ending) return "closed"
  if (c.waitsFor === "decision") return "waiting"
  if (!c.planned.length) return "report"
  // after a revision was asked for, the agents are at work again
  if (c.specialists.some((s) => s.state === "working")) return "evidence"
  return "challenge"
}

/** The defect's name, once there is one: a photo has none until the model or a person has named it (UNCLASSIFIED in app/schemas/event.py). */
export const defectOf = (e: Case["event"] | undefined) => (e?.defect_type && e.defect_type !== "unclassified" ? e.defect_type : null)

/** What the 3D booth shows for it. */
export function viewOf(c: Case, focus: Focus | null): CaseView {
  const pick = (states: string[]) => c.specialists.filter((s) => states.includes(s.state)).map((s) => FOCUS[s.name])
  return { moment: c.moment, defect: defectOf(c.event), busy: pick(["working"]), done: pick(["done"]), focus }
}

// ---------------------------------------------------------------- the progress line

export type StageId = "report" | "evidence" | "challenge" | "decision" | "result"
export type Stage = { id: StageId; label: string; state: "done" | "now" | "todo" | "skipped" }

export function stagesOf(c: Case): Stage[] {
  const at = { report: 0, evidence: 1, challenge: 2, waiting: 3, approved: 5, rejected: 5, closed: 5, failed: -1 }[c.moment]
  const reached = at >= 0 ? at : c.critique ? 2 : c.planned.length ? 1 : 0
  const skipsPerson = c.ending === "monitored" || c.ending === "no_defect" || c.ending === "invalid"
  const skipsAgents = c.ending === "no_defect" || c.ending === "invalid"
  const label = c.ending === "approved" ? "Ticket created" : c.ending === "rejected" ? "No ticket" : c.ending ? "Closed, no ticket" : "Ticket"
  const all: [StageId, string][] = [["report", "Report received"], ["evidence", "Evidence gathered"], ["challenge", "Conclusion tested"], ["decision", "Your decision"], ["result", label]]
  return all.map(([id, text], i) => {
    if (id === "decision" && skipsPerson) return { id, label: "No decision needed", state: "skipped" }
    if ((id === "evidence" || id === "challenge") && skipsAgents) return { id, label: text, state: "skipped" }
    return { id, label: text, state: i < reached ? "done" : i === reached ? "now" : "todo" }
  })
}

/** How many steps had been stored when a stage was complete: where the replay jumps to. */
export function endOfStage(steps: Step[], id: StageId): number {
  const nodes: Record<StageId, string[]> = {
    report: ["plan_investigation", "record_invalid", "record_no_defect"],
    evidence: ["synthesise"],
    challenge: ["route_decision"],
    decision: ["human_review"],
    result: ["notify", "record_observation", "record_invalid", "record_no_defect"],
  }
  let end = 0
  steps.forEach((s, i) => {
    // the decision is shown while it is open: at the pause, not after it
    const hit = id === "decision" ? s.kind === "interrupt" && s.node === "human_review" : s.kind === "node" && !s.namespace && nodes[id].includes(s.node)
    if (hit) end = i + 1
  })
  return end
}

// ---------------------------------------------------------------- one sentence: what is happening, and why

const COUNT = ["No", "One", "Two", "Three", "Four"]
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`)
const SUBJECT: Record<SpecialistName, string> = { environment: "the booth's air", equipment: "its equipment", process: "the paint and the procedures", history: "earlier cases" }
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`)

/** The routing rule in words (app/graph/routing.py; 3 is its default threshold). */
export function whyTicket(c: Case): string {
  const often = (c.recurrence ?? 0) >= 3
  const serious = c.severity === "high" || c.severity === "critical"
  if (often) return `This defect was reported ${times(c.recurrence!)} within an hour in this booth. From three on, a fixed rule asks for action.`
  if (serious) return `The severity is ${c.severity}, and for that a fixed rule asks for action.`
  return "The fixed rule asks for action."
}

export function sayNow(c: Case): { now: string; why: string } {
  const working = c.specialists.filter((s) => s.state === "working")
  switch (c.moment) {
    case "failed":
      return c.ending === "invalid"
        ? { now: "The report could not be used.", why: "It is incomplete or names an unknown defect, so no investigation was started." }
        : { now: "The run stopped before it was finished.", why: "Nothing was decided and no ticket was created. You can start the scenario again." }
    case "report":
      if (c.waitsFor === "label" && c.photo === "failed") return { now: "The vision model did not answer. Please name the defect.", why: "Its service could not be reached. The investigation goes on with your answer." }
      if (c.waitsFor === "label") return { now: "The vision model is not sure what it sees. Please name the defect.", why: "Below its confidence limit it does not guess. The investigation goes on with your answer." }
      if (c.photo === "new") return { now: "A photo has arrived from the line.", why: "The vision model looks at it first, to find out which defect it shows." }
      if (c.last === "classify_defect" && c.photo && defectOf(c.event)) return { now: `The vision model has named the defect: ${TERMS[defectOf(c.event) as TermId]?.label.toLowerCase()}.`, why: "It was sure enough, so its answer is used and the investigation goes on." }
      if (c.last === "triage") return { now: "Looking for similar earlier cases.", why: "The first run after a start takes about ten seconds longer, because the search has to load." }
      if (c.recurrence !== null) return { now: "The report is in. Now the specialists are chosen.", why: `The same defect was reported ${times(c.recurrence)} within an hour in this booth, this report included.` }
      return { now: "A defect report has arrived from the line.", why: "First it is checked, and similar earlier cases are looked up." }
    case "evidence":
      if (c.secondRound) return { now: `The critic has sent ${working.length === 1 ? "one specialist" : "specialists"} back to look again.`, why: "A check was missing, or a second look was asked for. This happens at most once." }
      return working.length === c.specialists.length
        ? { now: `${COUNT[working.length]} specialists are looking for the cause at the same time.`, why: `They check ${list(working.map((s) => SUBJECT[s.name]))}.` }
        : { now: `${COUNT[c.specialists.length - working.length]} of ${COUNT[c.specialists.length].toLowerCase()} specialists ${c.specialists.length - working.length === 1 ? "has" : "have"} finished.`, why: `Still checking: ${list(working.map((s) => SUBJECT[s.name]))}.` }
    case "challenge":
      if (c.last === "human_review" || (c.revisions && c.last === "draft_ticket")) return { now: "The draft is being written again.", why: "Your comment is added to it. Then it comes back to you." }
      if (c.route === "action_required") return { now: "The rule asks for action, so a ticket is being drafted.", why: whyTicket(c) }
      if (c.critique) return { now: "The critic is done. Now a fixed rule decides what happens.", why: "Plain Python decides, not a model." }
      return { now: "The critic is testing the conclusion.", why: "It compares every claim with what the tools really returned." }
    case "waiting":
      return { now: c.revisions ? "The new draft is ready. It is your decision again." : "The agents have stopped. Now you decide.", why: whyTicket(c) }
    case "approved":
      return { now: "Approved. One ticket was created.", why: `${c.reviewer ? `${c.reviewer} approved it.` : "A person approved it."} The case is closed, and the next similar case will remember it.` }
    case "rejected":
      return { now: "Rejected. No ticket was created.", why: `${c.reviewer ? `${c.reviewer} rejected the draft.` : "A person rejected the draft."} The case is closed, and the next similar case will remember it.` }
    case "closed":
      return c.ending === "no_defect"
        ? { now: "The photo shows no defect.", why: "There is nothing to investigate, so the run has ended." }
        : { now: "No action needed. The case is only recorded.", why: `The defect was reported ${times(c.recurrence ?? 1)} within an hour and its severity is ${c.severity ?? "low"}. Below three reports and high severity, the fixed rule only keeps watch.` }
  }
}

// ---------------------------------------------------------------- what a specialist found, as readings

/** `off`: outside what is normal. `short` is the same in a few words, for the summary sentence; `says` for the row's conclusion. */
export type Reading = { term: TermId | null; label: string; value: string; normal: string; off: boolean; short: string; says?: string }

type Row = { last_hour_mean: number; baseline_mean: number; delta: number; beyond_demo_threshold: boolean }
const METRICS: [TermId, string, string, number][] = [["humidity_pct", "Humidity", "%", 0], ["airflow_m_s", "Airflow", "m/s", 2], ["temperature_c", "Temperature", "°C", 1], ["filter_dp_pa", "Filter pressure", "Pa", 0]]
/** The air compared with normal: [more, less]. */
const AIR: Partial<Record<TermId, [string, string]>> = { humidity_pct: ["more humid", "drier"], airflow_m_s: ["faster", "slower"], temperature_c: ["warmer", "colder"] }
const sentence = (s: string) => s.replaceAll("_", " ").replace(/^./, (x) => x.toUpperCase())
const PART: Record<string, string> = { spray_nozzle: "Spray nozzle", exhaust_filter: "Exhaust filter", booth_hvac: "Air conditioning (HVAC)" }

/** The numbers behind a finding, or behind the lookups so far, taken from the recorded tool results. Unknown shapes give an empty list. */
export function readingsOf(f: Pick<Finding, "tool_calls" | "sop_references">, defect: string | null): Reading[] {
  const out: Reading[] = []
  const resultOf = (name: string) => f.tool_calls?.findLast((t) => t.name === name)?.result as Record<string, { mean?: number; last_hour_mean?: number }> | undefined
  if (!resultOf("compare_telemetry")) {
    // not compared yet: the values as they are, and the normal ones as soon as they have been read
    const [last, usual] = [resultOf("get_telemetry_window"), resultOf("get_telemetry_baseline")]
    for (const [id, label, unit, digits] of METRICS) {
      const [now, normal] = [last?.[id]?.last_hour_mean, usual?.[id]?.mean]
      if (typeof now === "number") out.push({ term: id, label, value: `${now.toFixed(digits)} ${unit}`, normal: typeof normal === "number" ? `normally ${normal.toFixed(digits)} ${unit}` : "", off: false, short: "" })
    }
  }
  for (const call of f.tool_calls ?? []) {
    const r = call.result as Record<string, never> | null | undefined
    if (!r || typeof r !== "object") continue
    if (call.name === "compare_telemetry") {
      for (const [id, label, unit, digits] of METRICS) {
        const row = r[id] as Row | undefined
        if (!row || typeof row.delta !== "number") continue
        const way = row.delta > 0 ? "up" : "down"
        const by = Math.abs(row.delta).toFixed(digits)
        out.push({
          term: id, label, value: `${row.last_hour_mean.toFixed(digits)} ${unit}`, normal: `normally ${row.baseline_mean.toFixed(digits)} ${unit}`, off: row.beyond_demo_threshold,
          short: `${label.toLowerCase()} is ${way} ${by} ${id === "humidity_pct" ? "points" : unit}`,
          says: AIR[id]?.[way === "up" ? 0 : 1],
        })
      }
    } else if (call.name === "get_maintenance_history") {
      const overdue = (r.overdue_vs_demo_interval ?? []) as { component: string; days_since: number; demo_interval_days: number }[]
      for (const o of overdue) {
        const part = PART[o.component] ?? sentence(o.component)
        out.push({ term: null, label: part, value: `serviced ${Math.round(o.days_since)} days ago`, normal: `due every ${o.demo_interval_days} days`, off: true, short: `${part.toLowerCase()} service is overdue`, says: `${part.toLowerCase()} service is overdue` })
      }
      if (!overdue.length) out.push({ term: null, label: "Maintenance", value: "nothing overdue", normal: "", off: false, short: "maintenance is up to date" })
    } else if (call.name === "get_booth_defect_mix" && defect) {
      const [same, total] = [Number((r.by_defect as Record<string, number> | undefined)?.[defect] ?? 0), Number(r.total ?? 0)]
      out.push({ term: null, label: "This booth, last 24 hours", value: `${same} of ${total} defects are of this kind`, normal: "", off: same >= 3, short: `${same} defects of this kind in a day`, says: "this defect is frequent here" })
    } else if (call.name === "get_active_material_batch" && r.batch) {
      const b = r.batch as { viscosity_s: number; hours_since_start: number }
      const [low, high] = (r.viscosity_demo_band_s ?? []) as number[]
      out.push({ term: "viscosity", label: "Paint viscosity", value: `${b.viscosity_s} s`, normal: low ? `normal band ${low} to ${high} s` : "", off: r.viscosity_in_demo_band === false, short: `the paint is too ${b.viscosity_s < low ? "thin" : "thick"}`, says: `the paint is too ${b.viscosity_s < low ? "thin" : "thick"}` })
      const fresh = b.hours_since_start <= 12 // RECENT_BATCH_HOURS in specialists/process.py
      out.push({ term: "batch", label: "Paint batch", value: `in use for ${Math.round(b.hours_since_start)} hours`, normal: fresh ? "changed recently" : "", off: fresh, short: `the paint batch was changed ${Math.round(b.hours_since_start)} hours before`, says: `the batch was changed ${Math.round(b.hours_since_start)} hours before` })
    } else if (call.name === "get_recurrence_pattern" && r.by_booth) {
      const booths = Object.keys(r.by_booth).length
      out.push({ term: "recurrence", label: "Whole plant, last 48 hours", value: `${r.total} reports`, normal: `in ${booths} booth${booths === 1 ? "" : "s"}`, off: false, short: "" })
      const shifts = Object.entries((r.this_booth_by_shift ?? {}) as Record<string, number>).sort((a, b) => b[1] - a[1])
      const all = shifts.reduce((n, [, k]) => n + k, 0)
      // the limits of specialists/history.py: at least 4 reports, 70 % of them in one shift
      if (all) out.push({ term: null, label: "This booth, by shift", value: `${shifts[0][1]} of ${all} in shift ${shifts[0][0]}`, normal: "", off: all >= 4 && shifts[0][1] / all >= 0.7, short: `most reports come from shift ${shifts[0][0]}`, says: `most reports here come from shift ${shifts[0][0]}` })
      const near = Object.entries((r.same_line_other_booths ?? {}) as Record<string, number>).filter(([, k]) => k >= 2).map(([b]) => b)
      if (near.length) out.push({ term: null, label: "Same defect on this line", value: `also at ${list(near)}`, normal: "", off: true, short: "", says: "other booths on this line have the defect too" })
    } else if (call.name === "recall_similar_cases" && typeof r.count === "number") {
      out.push({ term: null, label: "Similar past cases", value: r.count ? String(r.count) : "none yet", normal: "", off: false, short: "" })
    }
  }
  const found = resultOf("search_sops") as unknown
  const docs = [...new Set((f.sop_references ?? (Array.isArray(found) ? (found as { doc_id: string }[]) : [])).map((d) => d.doc_id))]
  if (docs.length) out.push({ term: "sop", label: "Procedures that apply", value: docs.join(", "), normal: "", off: false, short: "" })
  // a tool that was called twice (a second round) counts once, with its newest result
  return [...new Map(out.map((r) => [r.label, r])).values()].sort((a, b) => Number(b.off) - Number(a.off))
}

/** The limits of app/graph/nodes.py: from 0.5 a finding counts as a signal, from 0.75 as a strong one. */
export function strengthOf(f: Finding): { text: string; level: 0 | 1 | 2 } {
  if (f.status === "failed") return { text: "Not checked", level: 0 }
  return f.confidence >= 0.75 ? { text: "Strong signal", level: 2 } : f.confidence >= 0.5 ? { text: "Signal", level: 1 } : { text: "Nothing unusual", level: 0 }
}

const NORMAL: Record<SpecialistName, string> = {
  environment: "The booth's air looks normal.",
  equipment: "Nothing is overdue, and this defect is still rare here.",
  process: "The paint looks normal.",
  history: "No pattern: the defect looks local to this booth.",
}

/** What a finding means, in one sentence made from its readings. Null when they do not settle it: then the finding's own words are shown. */
export function concludes(name: SpecialistName, f: Finding, defect: string | null): string | null {
  const off = readingsOf(f, defect).filter((r) => r.off)
  if (strengthOf(f).level === 0) return off.length || f.confidence === 0 ? null : NORMAL[name]
  const said = off.flatMap((r) => r.says ?? [])
  if (name === "environment") {
    const filter = off.find((r) => r.term === "filter_dp_pa")
    const parts = [said.length && `the air is ${list(said)} than normal`, filter && (filter.short.includes(" up ") ? "the filter is more clogged than normal" : "the filter pressure is lower than normal")].filter((x) => typeof x === "string")
    return parts.length ? `${sentence(parts.join(", and "))}.` : null
  }
  return said.length ? `${sentence(list(said))}.` : null
}

/** The likely reason in one line, strongest finding first, or null when no specialist found a signal. */
export function likelyReason(c: Case): string | null {
  const strong = c.specialists.filter((s) => s.finding && strengthOf(s.finding).level > 0 && s.name !== "history").sort((a, b) => b.finding!.confidence - a.finding!.confidence)
  const parts = strong.flatMap((s) => readingsOf(s.finding!, defectOf(c.event)).filter((r) => r.off && r.short).slice(0, 2).map((r) => r.short))
  if (!parts.length) return strong[0]?.finding?.hypothesis ?? null
  return `${list(parts.slice(0, 3)).replace(/^./, (x) => x.toUpperCase())}.`
}

/** What the critic did, in one sentence. */
export function sayCritic(c: Case): string | null {
  const k = c.critique
  if (!k) return null
  const lowered = Object.keys(k.lowered ?? {})
  const said: string[] = []
  if (k.pass > 1) said.push("The critic sent specialists back once and then accepted the result.")
  if (lowered.length) said.push(`The critic lowered the confidence of ${list(lowered)}, because the tools did not support it.`)
  if (!said.length) said.push(k.issues.length ? `The critic noted ${k.issues.length} point${k.issues.length === 1 ? "" : "s"} and accepted the result.` : "The critic compared every claim with the tool results and found nothing to correct.")
  return said.join(" ")
}
