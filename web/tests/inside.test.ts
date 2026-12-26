import assert from "node:assert/strict"
import { test } from "node:test"
import { ticks } from "../src/components/charts/scale.ts"
import { docTitle, entityName, fit, layout3d, namesWithRoom, project, verb } from "../src/lib/kg.ts"
import { flowOf } from "../src/lib/search.ts"
import type { RagSearch } from "../src/lib/types.ts"

const e = (id: string, kind: string) => ({ id, kind, label: id })
const detail = {
  entities: [e("BOOTH-05", "booth"), e("PAINT-LINE-02", "line"), e("BOOTH-05:spray_nozzle", "equipment"), e("BOOTH-04", "booth"), e("far", "material")],
  edges: [
    { source: "BOOTH-05", relation: "on_line", target: "PAINT-LINE-02" },
    { source: "BOOTH-05", relation: "has", target: "BOOTH-05:spray_nozzle" },
    { source: "BOOTH-04", relation: "on_line", target: "PAINT-LINE-02" },
  ],
}

test("the graph puts the chosen thing in the middle and everything linked to it once, by steps", () => {
  const placed = layout3d(detail, "BOOTH-05")
  assert.deepEqual(placed.map((p) => [p.entity.id, p.hops]), [["BOOTH-05", 0], ["PAINT-LINE-02", 1], ["BOOTH-05:spray_nozzle", 1], ["BOOTH-04", 2]])
  assert.deepEqual(layout3d(detail, "nothing"), [])
})

test("the whole model fits its box, wide or narrow", () => {
  const placed = layout3d(detail, "BOOTH-05")
  for (const [w, h, tilt] of [[760, 600, 0.42], [350, 560, 1.1]]) for (const turn of [0, 1, 2.5]) {
    const unit = fit(placed, turn, tilt, w, h)
    for (const p of placed) {
      const at = project(p.at, turn, tilt)
      assert.ok(Math.abs(at.x * unit) <= w / 2 && Math.abs(at.y * unit) <= h / 2)
    }
  }
})

test("things are called what people call them", () => {
  assert.equal(entityName(e("BOOTH-05:spray_nozzle", "equipment")), "Spray nozzle")
  assert.equal(docTitle("SOP-PAINT-002 — Orange Peel Investigation (Synthetic)", "SOP-PAINT-002"), "Orange Peel Investigation")
  assert.equal(verb("used_in", true), "was used in")
  assert.equal(verb("used_in", false), "used the batch")
})

test("a passage keeps its real place in every list, and only cited passages are marked", () => {
  const row = (id: string) => ({ chunk_id: id, doc_id: id.split("#")[0], title: id, text: id, score: 1 })
  const many = Array.from({ length: 9 }, (_, i) => row(`D${i}#1`))
  const d = { bm25: many, vector: [...many].reverse(), fused: many, reranked: many, results: [row("D8#1")], citation_check: { kept: ["D8"], flags: [] } } as unknown as RagSearch
  const { lists, links, cited } = flowOf(d)
  assert.deepEqual([...cited], ["D8#1"])
  assert.equal(lists.bm25.at(-1)!.place, 9) // further down than the list shows, but cited
  assert.ok(links.filter((l) => l.cited).every((l) => l.id === "D8#1"))
  assert.ok(flowOf({ ...d, reranked: undefined } as unknown as RagSearch).links.some((l) => l.from === "fused" && l.to === "cited"))
})

test("an axis ends above its highest value, in round steps", () => {
  for (const max of [0.7, 9, 14, 33, 163]) {
    const t = ticks(max)
    assert.equal(t[0], 0)
    assert.ok(t.at(-1)! >= max, String(max))
    assert.ok(t.length <= 7)
  }
})

test("a name is left out where it would cover another one, never the one in the middle", () => {
  const at = (id: string, x: number, y: number, hops: number) => ({ id, x, y, hops, near: 0, name: "Orange Peel" })
  assert.deepEqual([...namesWithRoom([at("mid", 0, 0, 0), at("free", 300, 0, 1), at("under", 10, 10, 1), at("beside", 320, 60, 2)], false)], ["mid", "free", "beside"])
})
