import type { AgentState, Finding, ForkEdits, InvestigationDetail } from "./types"
import { defectName } from "./plant.ts"

// Two runs of the same case: what was changed, what became different, and what stayed. No DOM here, so Node can test it.

export type Side = { detail: InvestigationDetail; agent: AgentState }

export const findings = (s: Side): Finding[] => s.agent.reviewed_findings ?? s.detail.findings
export const eventOf = (s: Side) => s.agent.event ?? s.detail.event
export const runModel = (s: Side): string | null => s.agent.llm_model ?? findings(s).find((f) => f.specialist !== "equipment")?.provider ?? null
export const recurrence = (s: Side) => s.agent.recurrence_count ?? s.detail.recurrence_count
export const severityOf = (s: Side) => s.agent.severity ?? s.detail.severity

export type Change = { what: string; from: string; to: string }
const shown = (v: unknown, unit = "") => (v === null || v === undefined || v === "" ? "unknown" : `${v}${unit}`)

/** What the person changed before the copy ran, against the value the original had. */
export function changesOf(a: Side, edits: ForkEdits | null, models: [string, string] | null): Change[] {
  const out: Change[] = []
  const e = eventOf(a)
  const event = edits?.event
  if (event?.defect_type) out.push({ what: "Defect", from: defectName(e?.defect_type), to: defectName(event.defect_type) })
  if (event?.model_confidence !== undefined) out.push({ what: "Detection confidence", from: shown(e?.model_confidence), to: String(event.model_confidence) })
  for (const [key, value] of Object.entries(event?.telemetry ?? {})) {
    const humid = key === "humidity_pct"
    out.push({ what: humid ? "Humidity" : key, from: shown(e?.telemetry?.[key], humid ? " %" : ""), to: shown(value, humid ? " %" : "") })
  }
  if (edits?.recurrence_count !== undefined) out.push({ what: "Times seen in the last hour", from: shown(recurrence(a)), to: String(edits.recurrence_count) })
  if (edits?.specialists_planned) out.push({ what: "Specialists", from: (a.agent.specialists_planned ?? []).join(", "), to: edits.specialists_planned.join(", ") })
  if (models && models[0] !== models[1]) out.push({ what: "Model", from: models[0], to: models[1] })
  return out
}

/** Where a run ended, in words. */
export function endOf(s: Side): string {
  const { status } = s.detail
  if (status === "processing") return "still running"
  if (status === "failed") return "stopped with an error"
  if (status === "invalid") return "had a broken report"
  if (status === "no_defect") return "found no defect"
  if (status === "awaiting_label") return "waits for the photo's name"
  return s.agent.route === "action_required" || s.detail.ticket_draft ? "asks for action" : "is only watched"
}

/** The result in one sentence. */
export function verdict(a: Side, b: Side): string {
  if (b.detail.status === "processing") return "The copy is still running. This page follows it."
  const [x, y] = [endOf(a), endOf(b)]
  if (x !== y) return `Yes. The original ${x}, the copy ${y}.`
  if (severityOf(a) !== severityOf(b)) return `Partly. Both ${x === "asks for action" ? "ask for action" : "end the same way"}, but the severity is ${severityOf(b)} instead of ${severityOf(a)}.`
  return x === "asks for action" ? "No. Both runs ask for action, with the same severity." : x === "is only watched" ? "No. Both runs are only watched, with the same severity." : "No. Both runs ended the same way."
}
