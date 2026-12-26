import assert from "node:assert/strict"
import { test } from "node:test"
import { onScreen, placeOf, standsAt, stopsOf, times, whyLinked } from "../src/lib/trail.ts"

const doc = (path: string[]) => ({ doc_id: "INC-PAINT-002", title: "INC-PAINT-002 — Craters After a Supplier Change on BOOTH-08 (Synthetic Incident Report)", path })
const paint = doc(["BC-SILVER-455-L02-A --used_in--> BOOTH-05", "BC-SILVER-455-L02-A --of_material--> BC-SILVER-455", "INC-PAINT-002 --involved--> BC-SILVER-455"])
const line = doc(["BOOTH-07 --on_line--> PAINT-LINE-03", "BOOTH-08 --on_line--> PAINT-LINE-03", "INC-PAINT-002 --involved--> BOOTH-08"])

test("a trail is walked from the booth to the report, whichever way its links point", () => {
  const stops = stopsOf("BOOTH-05", paint)
  assert.deepEqual(stops.map((s) => s.kind), ["booth", "batch", "material", "document"])
  assert.deepEqual(stops.map((s) => s.by), [null, "used the batch", "is a batch of", "appears in"])
  assert.equal(stops[3].name, "Craters After a Supplier Change")
})

test("the reason for a link names what the booths share", () => {
  assert.equal(whyLinked(stopsOf("BOOTH-05", paint)), "Booth 5 sprays the same paint, BC-SILVER-455.")
  assert.equal(whyLinked(stopsOf("BOOTH-07", line)), "It happened in Booth 8, on the same line as Booth 7.")
  assert.equal(whyLinked(stopsOf("BOOTH-08", doc(["INC-PAINT-002 --involved--> BOOTH-08"]))), "It happened in Booth 8 itself.")
})

test("an incident stands at the booth its trail ends at, or the one the report names", () => {
  assert.equal(placeOf(stopsOf("BOOTH-07", line), ["BOOTH-01"]), "BOOTH-08")
  assert.equal(placeOf(stopsOf("BOOTH-05", paint), ["BOOTH-08"]), "BOOTH-08")
  assert.equal(placeOf(stopsOf("BOOTH-05", paint), []), null)
  const ground = (id: string) => ({ x: id === "BOOTH-05" ? -15 : 1, z: 0 })
  const at = standsAt(stopsOf("BOOTH-05", paint), "BOOTH-08", ground)
  assert.equal(at.length, 4)
  assert.equal(at[0].x, -15)
  assert.equal(at[3].x, 1)
})

test("matrices multiply as in three.js, and the middle of the view is the middle of the screen", () => {
  const one = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1]
  assert.deepEqual(times(one, move), move)
  assert.deepEqual(times(move, move).slice(12), [10, 12, 14, 1])
  assert.deepEqual(onScreen({ x: 0, y: 0, z: 0 }, one, 800, 600), { x: 400, y: 300 })
})
