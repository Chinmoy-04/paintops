export const shortId = (id: string) => id.slice(0, 8)

/** The API writes UTC timestamps without a zone ("2026-12-08T10:36:48"); read them as UTC. */
export function parseTs(ts: string): Date {
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(ts) ? ts : `${ts}Z`)
}

export function clock(ts: string | null | undefined): string {
  if (!ts) return "--:--:--"
  const d = parseTs(ts)
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleTimeString([], { hour12: false })
}

export function ago(ts: string | null | undefined, now = Date.now()): string {
  if (!ts) return "never"
  const s = Math.max(0, Math.round((now - parseTs(ts).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

export const words = (s: string | null | undefined) => (s ?? "").replaceAll("_", " ")

/** SOP titles and ticket text use em dashes ("SOP-PAINT-001 — Title"); the UI writes a plain hyphen. */
export const clean = (s: string | null | undefined) => (s ?? "").replaceAll("—", "-")

export function pretty(value: unknown): string {
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2)
    } catch {
      return value
    }
  }
  return JSON.stringify(value, null, 2)
}
