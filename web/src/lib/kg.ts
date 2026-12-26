import type { KgEntity, KgEntityDetail } from "./types"
import { boothName, defectName, lineName } from "./plant.ts"

// The knowledge graph as a small 3D model: where each thing stands, and where that is on the screen. No DOM here, so Node can test it.

export const KINDS = ["booth", "line", "equipment", "batch", "material", "defect", "document"] as const
export type Kind = (typeof KINDS)[number]
export const KIND_LABEL: Record<string, string> = { booth: "Booths", line: "Lines", equipment: "Equipment", batch: "Batches", material: "Materials", defect: "Defects", document: "Documents" }

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** "SOP-PAINT-002 — Orange Peel Investigation (Synthetic)" without its number and its stamp. */
export const docTitle = (title: string, id = "") => title.replace(id, "").replace(/^\s*[—-]\s*/, "").replace(/\s*\(Synthetic[^)]*\)\s*$/, "")

/** What people call it; the id stays visible beside it. */
export function entityName(e: Pick<KgEntity, "id" | "kind" | "label">): string {
  if (e.kind === "booth") return boothName(e.id)
  if (e.kind === "line") return lineName(e.id)
  if (e.kind === "defect") return defectName(e.id.replace(/^defect:/, ""))
  if (e.kind === "equipment") return capital((e.id.split(":")[1] ?? e.id).replaceAll("_", " ")).replace(/hvac/i, "HVAC")
  if (e.kind === "document") return docTitle(e.label, e.id)
  return e.id
}
/** One word for the kind; a document says which sort it is. */
export const kindName = (e: KgEntity) => (e.kind === "document" ? String(e.doc_type ?? "document") : e.kind)

/** A link in words, read from the thing in the middle: "has", "used in", and the same link from its other end. */
const VERBS: Record<string, [string, string]> = {
  on_line: ["stands on", "has the booth"],
  has: ["has", "belongs to"],
  used_in: ["was used in", "used the batch"],
  of_material: ["is a batch of", "came in the batch"],
  addressed_by: ["is covered by", "covers"],
  involved: ["involved", "appears in"],
  showed: ["showed", "was seen in"],
}
export const verb = (relation: string, outgoing: boolean) => VERBS[relation]?.[outgoing ? 0 : 1] ?? relation.replaceAll("_", " ")

export type Point = { x: number; y: number; z: number }
/** Paper above, the plant in the middle, paint below: the height says what kind of thing it is. */
const HEIGHT: Record<string, number> = { document: 0.95, defect: 0.55, line: 0.3, booth: 0, equipment: -0.35, batch: -0.75, material: -1.05 }

export type Placed = { entity: KgEntity; at: Point; hops: number; from: string | null }

/** The chosen thing in the middle, everything one step away in a ring round it, everything two steps away behind what it hangs on. */
export function layout3d(detail: Pick<KgEntityDetail, "entities" | "edges">, centre: string): Placed[] {
  const near = new Map<string, string[]>()
  for (const { source, target } of detail.edges) {
    near.set(source, [...(near.get(source) ?? []), target])
    near.set(target, [...(near.get(target) ?? []), source])
  }
  const by = new Map(detail.entities.map((e) => [e.id, e]))
  const order = (a: string, b: string) => {
    const [p, q] = [by.get(a)!, by.get(b)!]
    return KINDS.indexOf(p.kind as Kind) - KINDS.indexOf(q.kind as Kind) || a.localeCompare(b)
  }
  const mid = by.get(centre)
  if (!mid) return []
  const out: Placed[] = [{ entity: mid, at: { x: 0, y: 0, z: 0 }, hops: 0, from: null }]
  const angle = new Map<string, number>()
  const seen = new Set([centre])
  const place = (id: string, a: number, r: number, hops: number, from: string) => {
    angle.set(id, a)
    seen.add(id)
    const e = by.get(id)!
    out.push({ entity: e, at: { x: Math.cos(a) * r, y: (HEIGHT[e.kind] ?? 0) - (HEIGHT[mid.kind] ?? 0) * 0.5, z: Math.sin(a) * r }, hops, from })
  }
  const first = [...new Set(near.get(centre) ?? [])].filter((id) => by.has(id)).sort(order)
  // every second one a little further out, so a full ring does not become a wall of names
  first.forEach((id, i) => place(id, (i / first.length) * Math.PI * 2, first.length > 9 && i % 2 ? 1.75 : 1.25, 1, centre))
  for (const parent of first) {
    const next = [...new Set(near.get(parent) ?? [])].filter((id) => by.has(id) && !seen.has(id)).sort(order)
    const room = Math.min(1.5, ((Math.PI * 2) / first.length) * 0.9)
    next.forEach((id, i) => place(id, angle.get(parent)! + (next.length > 1 ? (i / (next.length - 1) - 0.5) * room : 0), next.length > 7 && i % 2 ? 2.7 : 2.25, 2, parent))
  }
  return out
}

export type OnScreen = { x: number; y: number; scale: number; near: number }
const EYE = 6
/** `turn` round the middle and `tilt` from above, in radians. x and y are in the model's units; y points down. */
export function project(p: Point, turn: number, tilt: number): OnScreen {
  const x = p.x * Math.cos(turn) - p.z * Math.sin(turn)
  const z = p.x * Math.sin(turn) + p.z * Math.cos(turn)
  const y = p.y * Math.cos(tilt) - z * Math.sin(tilt)
  const depth = z * Math.cos(tilt) + p.y * Math.sin(tilt) // toward the eye
  const scale = EYE / (EYE - depth)
  return { x: x * scale, y: -y * scale, scale, near: depth }
}

/** Pixels for one unit so that everything fits a box, with room for the names at its edges (they hang below their points). */
export function fit(points: Placed[], turn: number, tilt: number, width: number, height: number) {
  const at = points.map((p) => project(p.at, turn, tilt))
  const reach = (f: (p: OnScreen) => number) => Math.max(0.6, ...at.map((p) => Math.abs(f(p))))
  return Math.min((width / 2 - (width < 560 ? 58 : 88)) / reach((p) => p.x), (height / 2 - 40) / Math.max(0.6, ...at.map((p) => -p.y)), (height / 2 - 92) / Math.max(0.5, ...at.map((p) => p.y)), 260)
}

/** The side to look from where the names cover each other least. */
export function bestTurn(points: Placed[], tilt: number, width: number, height: number): number {
  let best = 0
  let least = Infinity
  for (let i = 0; i < 48; i++) {
    const turn = (i / 48) * Math.PI * 2
    const unit = fit(points, turn, tilt, width, height)
    const at = points.map((p) => project(p.at, turn, tilt))
    let cover = 0
    for (let a = 0; a < at.length; a++)
      for (let b = a + 1; b < at.length; b++) {
        const w = (width < 560 ? 112 : 150) - Math.abs(at[a].x - at[b].x) * unit
        const h = 56 - Math.abs(at[a].y - at[b].y) * unit
        if (w > 0 && h > 0) cover += w * h
      }
    if (cover < least) [best, least] = [turn, cover]
  }
  return best
}

/**
 * Which names there is room for, in pixels: the middle first, then the nearest steps and points. A name must not lie on another
 * name or on a point that matters as much. The rest come back when the model is turned, or on hover and focus.
 */
export function namesWithRoom(items: { id: string; x: number; y: number; hops: number; near: number; name: string }[], narrow: boolean): Set<string> {
  const letter = narrow ? 6.6 : 7.6
  const max = narrow ? 112 : 176
  const radius = (hops: number) => [28, 20, 16][hops] ?? 16
  const box = (p: (typeof items)[number]) => {
    const wide = p.name.length * letter
    const w = Math.min(max, wide)
    return { l: p.x - w / 2, r: p.x + w / 2, t: p.y + radius(p.hops) + 4, b: p.y + radius(p.hops) + 4 + (wide > max ? 2 : 1) * 17 + 17 }
  }
  const taken: ReturnType<typeof box>[] = []
  const out = new Set<string>()
  for (const p of [...items].sort((a, b) => a.hops - b.hops || b.near - a.near)) {
    const b = box(p)
    const onPoint = items.some((q) => q !== p && q.hops <= p.hops && q.x > b.l - radius(q.hops) + 9 && q.x < b.r + radius(q.hops) - 9 && q.y > b.t - radius(q.hops) + 9 && q.y < b.b + radius(q.hops) - 9)
    if (p.hops > 0 && (onPoint || taken.some((q) => b.l < q.r && b.r > q.l && b.t < q.b && b.b > q.t))) continue
    taken.push(b)
    out.add(p.id)
  }
  return out
}
