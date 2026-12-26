import { DEFECT_TERMS, type TermId } from "../content/terms.ts"
import type { Sign } from "../world/store.ts"
import type { Booth, InvestigationSummary } from "./types.ts"

// What the control room, the booth close-up, the review inbox and the tickets say about the plant. Plain functions, so Node
// can test them (tests/plant.test.ts).

type Telemetry = NonNullable<Booth["latest_telemetry"]>
export type Metric = Exclude<keyof Telemetry, "ts">

/**
 * What is normal for the air of a booth, and how far a value may move before it counts. `normal` is the middle of what the
 * synthetic plant produces (app/database/seed.py); `drift` is the limit the environment specialist uses
 * (DEMO_SIGNAL_DELTAS in app/graph/specialists/environment.py): below 0, only less is a problem.
 */
export const METRICS: { id: Metric & TermId; label: string; unit: string; digits: number; normal: number; drift: number; off: string; short: string }[] = [
  { id: "humidity_pct", label: "Humidity", unit: "%", digits: 0, normal: 50, drift: 8, off: "humidity is high", short: "humidity high" },
  { id: "airflow_m_s", label: "Airflow", unit: "m/s", digits: 2, normal: 2.1, drift: -0.15, off: "airflow is low", short: "airflow low" },
  { id: "temperature_c", label: "Temperature", unit: "°C", digits: 1, normal: 23, drift: 1, off: "it is too warm", short: "too warm" },
  { id: "filter_dp_pa", label: "Filter pressure", unit: "Pa", digits: 0, normal: 125, drift: 40, off: "the filter is clogging", short: "filter clogging" },
]

export type Level = (typeof METRICS)[number] & { value: number; isOff: boolean }
export function levelsOf(t: Booth["latest_telemetry"]): Level[] {
  if (!t) return []
  return METRICS.map((m) => ({ ...m, value: t[m.id], isOff: m.drift > 0 ? t[m.id] - m.normal >= m.drift : t[m.id] - m.normal <= m.drift }))
}

export type BoothState = "running" | "waiting" | "failed" | "drift" | "ok"

/**
 * Running beats waiting, waiting beats a failed run, and that beats a reading outside normal. A run left `processing` by a
 * restart is not running, so "running" also needs the API to report active runs. `investigations` are newest first.
 */
export function boothState(b: Booth, investigations: InvestigationSummary[], activeRuns: number): BoothState {
  const mine = investigations.filter((i) => i.booth_id === b.booth_id)
  if (activeRuns > 0 && mine.some((i) => i.status === "processing")) return "running"
  if (b.awaiting_approval > 0 || mine.some((i) => i.status === "awaiting_label")) return "waiting"
  if (mine.find((i) => i.status !== "processing")?.status === "failed") return "failed"
  return levelsOf(b.latest_telemetry).some((l) => l.isOff) ? "drift" : "ok"
}
export const SIGN: Record<BoothState, Sign> = { running: "run", waiting: "wait", failed: "fail", drift: "fail", ok: null }

export const list = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`)
const capital = (s: string) => s.replace(/^./, (x) => x.toUpperCase())
export const boothName = (id: string | null | undefined) => (id ?? "").replace(/^BOOTH-0?/, "Booth ")
/** "runs_sags" by its real name; a photo that nobody has named yet has none. */
export const defectName = (id: string | null | undefined) => DEFECT_TERMS[id as keyof typeof DEFECT_TERMS]?.label ?? (id && id !== "unclassified" ? capital(id.replaceAll("_", " ")) : "Photo without a name")
export const lineName = (id: string) => id.replace(/^PAINT-LINE-0?/, "Line ")
export const COATS: Record<string, { label: string; term: TermId }> = { primer: { label: "Primer", term: "primer" }, base: { label: "Basecoat", term: "basecoat" }, clear: { label: "Clearcoat", term: "clearcoat" } }

/** A booth in a few words, for its label. */
export function shortState(b: Booth, state: BoothState): string {
  if (state === "running") return "agents at work"
  if (state === "waiting") return b.awaiting_approval ? `${b.awaiting_approval} to review` : "photo to label"
  if (state === "failed") return "run failed"
  const off = levelsOf(b.latest_telemetry).filter((l) => l.isOff)
  return state === "drift" ? `${off[0].short}${off.length > 1 ? ` +${off.length - 1}` : ""}` : "normal"
}

/** What is outside normal at a booth, as a sentence, or null. */
export function sayAir(b: Booth): string | null {
  const off = levelsOf(b.latest_telemetry).filter((l) => l.isOff)
  return off.length ? `${capital(list(off.map((l) => l.off)))}.` : null
}

const RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 }
/** The order to work in: the most serious case first, and of those the one that has waited longest. */
export const byUrgency = (a: InvestigationSummary, b: InvestigationSummary) => (RANK[a.severity ?? ""] ?? 4) - (RANK[b.severity ?? ""] ?? 4) || (a.created_at ?? "").localeCompare(b.created_at ?? "")

/** The first sentence of the control room: what waits for a person. The list below it names the booths outside normal, so their number is only said when nothing waits. */
export function sayPlant(waiting: number, labels: number, off: number, running: number): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`
  const person = [waiting && n(waiting, "case waits", "cases wait") + " for your decision", labels && n(labels, "photo needs", "photos need") + " a name"].filter((x) => typeof x === "string")
  const rest = [!person.length && off && n(off, "booth is", "booths are") + " outside normal", running && n(running, "investigation is", "investigations are") + " running"].filter((x) => typeof x === "string")
  if (!person.length) return `Nothing waits for you.${rest.length ? ` ${capital(list(rest))}.` : " All booths are normal."}`
  return `${capital(list(person))}.${rest.length ? ` ${capital(list(rest))}.` : ""}`
}

/** "[SYNTHETIC] Inspect orange_peel at BOOTH-03 (rev 1)" as people say it. A title a reviewer has written stays as it is. */
export const ticketTitle = (title: string) =>
  title
    .replace(/^\[SYNTHETIC\]\s*/, "")
    .replaceAll("—", "-")
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (w) => w.replaceAll("_", " "))
    .replace(/\bBOOTH-0?(\d)\b/g, "Booth $1")
    .replace(/\(rev (\d+)\)/, "(revision $1)")
export const boothIn = (title: string) => /\bBOOTH-0\d\b/.exec(title)?.[0] ?? null
