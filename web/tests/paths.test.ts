import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { edgesOf, PLACE, WAYS } from "../src/lib/paths.ts"
import { SPECIALIST_NODES } from "../src/lib/graph.ts"

// The graph as app/graph/builder.py writes it.
const code = readFileSync(new URL("../../app/graph/builder.py", import.meta.url), "utf8")
const nodes = [...[...code.matchAll(/add_node\("(\w+)"/g)].map((m) => m[1]), ...SPECIALIST_NODES]
const edges = new Set<string>()
for (const [, a, b] of code.matchAll(/add_edge\((\w+|"\w+"), (\w+|"\w+")\)/g)) {
  const name = (s: string) => (s === "START" ? ["__start__"] : s === "END" ? ["__end__"] : s === "node" ? SPECIALIST_NODES : [s.replaceAll('"', "")])
  for (const x of name(a)) for (const y of name(b)) edges.add(`${x}>${y}`)
}
for (const [, from, to] of code.matchAll(/add_conditional_edges\(\s*"(\w+)",\s*\w+,\s*(\{[^}]*\}|\[[^\]]*\]|\w+)/g)) {
  if (to.includes("SPECIALIST_NODES")) for (const s of SPECIALIST_NODES) edges.add(`${from}>${s}`)
  for (const [, t] of to.matchAll(to.startsWith("{") ? /:\s*"(\w+)"/g : /"(\w+)"/g)) edges.add(`${from}>${t}`)
}

test("every step of the backend's graph has a place in the drawing", () => {
  assert.ok(nodes.length > 15)
  for (const n of nodes) assert.ok(PLACE[n], n)
  for (const n of Object.keys(PLACE)) assert.ok(n.startsWith("__") || nodes.includes(n), `${n} is gone from the backend`)
})

test("each way follows real edges from the start to the end, through its own ending", () => {
  for (const w of WAYS) {
    for (const e of edgesOf(w.way).keys()) assert.ok(edges.has(e), `${w.id}: ${e}`)
    assert.equal(w.way[0], "__start__")
    assert.equal(w.way.at(-1), "__end__")
    assert.ok(w.way.flat().includes(w.end), w.id)
  }
})

test("together the ways use every edge but the question asked again", () => {
  const used = new Set(WAYS.flatMap((w) => [...edgesOf(w.way).keys()]))
  const rest = [...edges].filter((e) => !used.has(e)).sort()
  assert.deepEqual(rest, ["human_review>human_review", "label_image>record_no_defect"])
})
