import type { KgRelated } from "./types"
import { docTitle, verb, type Point } from "./kg.ts"
import { boothName, lineName } from "./plant.ts"

// The trails the agents follow through the knowledge graph, from a booth to an old incident report, and where each stop of a
// trail stands in the plant. No DOM here, so Node can test it.

export type Stop = { id: string; kind: "booth" | "line" | "batch" | "material" | "document"; name: string; /** The link that leads here, in words. */ by: string | null }

const kindOf = (id: string): Stop["kind"] =>
  id.startsWith("BOOTH-") ? "booth" : id.startsWith("PAINT-LINE-") ? "line" : /^(INC|SOP|TSG)-/.test(id) ? "document" : /-L\d+-[A-Z]$/.test(id) ? "batch" : "material"
/** An incident's name without the booth it says at its end: the picture shows that. */
export const incidentTitle = (doc: Pick<KgRelated, "title" | "doc_id">) => docTitle(doc.title, doc.doc_id).replace(/ on BOOTH-\d+$/, "")

/** "A --used_in--> B" for each step, in whichever direction the link points, as stops in the order they are walked. */
export function stopsOf(start: string, doc: Pick<KgRelated, "path" | "title" | "doc_id">): Stop[] {
  const stops: Stop[] = [{ id: start, kind: kindOf(start), name: boothName(start), by: null }]
  let here = start
  for (const step of doc.path) {
    const m = /^(.+?) --(.+?)--> (.+)$/.exec(step)
    if (!m) break
    const out = m[1] === here
    here = out ? m[3] : m[1]
    const kind = kindOf(here)
    stops.push({ id: here, kind, name: kind === "booth" ? boothName(here) : kind === "line" ? lineName(here) : kind === "document" ? incidentTitle(doc) : here, by: verb(m[2], out) })
  }
  return stops
}

/** Why an old incident says something about this booth, in one sentence. */
export function whyLinked(stops: Stop[]): string {
  const start = stops[0].name
  const via = stops.slice(1, -1)
  const paint = via.find((s) => s.kind === "material")
  const line = via.find((s) => s.kind === "line")
  const booth = via.find((s) => s.kind === "booth")
  if (!via.length) return `It happened in ${start} itself.`
  if (paint) return `${start} sprays the same paint, ${paint.id}.`
  if (line && booth) return `It happened in ${booth.name}, on the same line as ${start}.`
  return `Linked through ${via.map((s) => s.name).join(" and ")}.`
}

/** Where the incident happened: the booth its trail ends at, or the first one its own links name. */
export const placeOf = (stops: Stop[], booths: string[]) => (stops.at(-2)?.kind === "booth" ? stops.at(-2)!.id : (booths[0] ?? null))

type Ground = (booth: string) => { x: number; z: number } | null
/** Where each stop stands, in metres: over its booth, in the aisle beside its line, or, for paint, in the air between the two booths. */
export function standsAt(stops: Stop[], end: string | null, ground: Ground): Point[] {
  const a = ground(stops[0].id) ?? { x: 0, z: 0 }
  const b = (end && ground(end)) || a
  return stops.map((s) => {
    const own = s.kind === "booth" ? ground(s.id) : null
    if (own) return { x: own.x, y: 4, z: own.z }
    if (s.kind === "batch") return { x: a.x + 5, y: 9, z: a.z + (b.z - a.z) * 0.12 }
    if (s.kind === "material") return { x: (a.x + b.x) / 2 - 5, y: 15.5, z: (a.z + b.z) / 2 }
    if (s.kind === "line") return { x: a.x + (b.x - a.x) * 0.3, y: 2, z: a.z - 4.5 }
    return { x: a.x === b.x && a.z === b.z ? b.x - 8 : b.x, y: 10, z: b.z } // its own booth: behind, clear of the other trails
  })
}

/** A point on the way from one stop to the next: a cable that rises a little. */
export function along(a: Point, b: Point, t: number): Point {
  const lift = Math.sin(t * Math.PI) * Math.min(3, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * 0.16)
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + lift, z: a.z + (b.z - a.z) * t }
}

/** A 4 x 4 matrix times another, both in columns, as three.js keeps them. */
export function times(a: number[], b: number[]): number[] {
  return Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0))
}
/** Where a point of the plant is on the screen, in pixels. */
export function onScreen(p: Point, m: number[], width: number, height: number): { x: number; y: number } {
  const at = (row: number) => m[row] * p.x + m[row + 4] * p.y + m[row + 8] * p.z + m[row + 12]
  const w = at(3)
  return { x: ((at(0) / w + 1) / 2) * width, y: ((1 - at(1) / w) / 2) * height }
}
