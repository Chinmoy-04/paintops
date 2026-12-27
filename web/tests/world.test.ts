import assert from "node:assert/strict"
import { test } from "node:test"
import { boothPlace, CHANNELS, CHAPTERS, closeUp, controlState, damp, flightState, flown, LAST, layerNow, layers, placeState, PLACES, progressAt, storyState, SWAP } from "../src/world/stations.ts"
import { BRISK, CALM, governor, lowerQuality, pacer, pickTier, type Quality } from "../src/world/tier.ts"

const tops = [0, 1000, 2500, 5000, 6000, 7000, 8000, 9000, 10000]

test("scroll maps to a fractional chapter and stays inside the story", () => {
  assert.equal(CHAPTERS.length, tops.length)
  assert.equal(progressAt(-50, tops), 0)
  assert.equal(progressAt(500, tops), 0.5)
  assert.equal(progressAt(1750, tops), 1.5)
  assert.equal(progressAt(10000, tops), LAST)
  assert.equal(progressAt(99999, tops), LAST)
  assert.equal(progressAt(100, []), 0)
})

test("progress only grows as the page scrolls down", () => {
  let last = -1
  for (let y = 0; y <= 11000; y += 13) {
    const p = progressAt(y, tops)
    assert.ok(p >= last)
    last = p
  }
})

test("the state is finite, continuous and the same in both directions", () => {
  for (const narrow of [false, true]) {
    const down: string[] = []
    let prev = storyState(0, narrow)
    for (let i = 0; i <= 4000; i++) {
      const s = storyState((i / 4000) * LAST, narrow)
      for (const c of CHANNELS) assert.ok(Number.isFinite(s[c]), c)
      // 2 mm of scroll never moves the camera more than half a metre
      assert.ok(Math.hypot(s.px - prev.px, s.py - prev.py, s.pz - prev.pz) < 0.5, `jump at ${(i / 4000) * LAST}`)
      down.push(JSON.stringify(s))
      prev = s
    }
    for (let i = 4000; i >= 0; i -= 97) assert.equal(JSON.stringify(storyState((i / 4000) * LAST, narrow)), down[i])
  }
})

test("effects stay between 0 and 1 and the camera above the floor", () => {
  for (let i = 0; i <= 2000; i++) {
    const s = storyState((i / 2000) * LAST)
    for (const c of ["xray", "env", "equip", "proc", "hist", "wait", "ok", "peel", "tunnel", "explode", "plant", "day"] as const)
      assert.ok(s[c] >= 0 && s[c] <= 1, `${c} at ${(i / 2000) * LAST}`)
    assert.ok(s.py > 0.6)
  }
})

test("the flight into a booth is one move: no jump, over the booths in between, and high up when the detailed booth takes over", () => {
  for (let n = 1; n <= 9; n++) {
    const id = `BOOTH-0${n}`
    const b = boothPlace(id)!
    const c = controlState(id)
    const from = { ...c, px: c.px - b.x + 1, tx: c.tx - b.x + 1, pz: c.pz - b.z, tz: c.tz - b.z }
    const to = closeUp("front", { x: 0, y: 0 })
    const end = flightState(from, to, 1)
    for (const c of CHANNELS) assert.ok(Math.abs(end[c] - to[c]) < 1e-9, c)
    let prev = flightState(from, to, 0)
    assert.ok(Math.hypot(prev.px - from.px, prev.py - from.py, prev.pz - from.pz) < 1e-9)
    let step = 0
    for (let i = 1; i <= 480; i++) {
      const s = flightState(from, to, i / 480)
      const move = Math.hypot(s.px - prev.px, s.py - prev.py, s.pz - prev.pz)
      assert.ok(Math.abs(move - step) < 0.02, `${id}: a jerk at ${i / 480}`) // metres, in steps of 5 ms
      if (flown(i / 480) < SWAP) assert.ok(s.py > 15, `${id}: too low at the swap`) // the ceilings are open from 15 m up
      if (s.px > 10.5) assert.ok(s.py > 4, `${id}: through the next booth`)
      ;[prev, step] = [s, move]
    }
  }
})

test("the camera never passes through the solid back wall of the booth", () => {
  for (const narrow of [false, true]) {
    let prev = storyState(0, narrow)
    for (let i = 1; i <= 8000; i++) {
      const s = storyState((i / 8000) * LAST, narrow)
      const crosses = prev.pz > -2.5 !== s.pz > -2.5
      if (crosses) assert.ok(s.py > 3.8 || s.px < -5.2 || s.px > 7.2, `through the wall at ${(i / 8000) * LAST}: ${s.px}, ${s.py}`)
      prev = s
    }
  }
})

test("the line never runs backwards, and stands still while a person is needed", () => {
  let prev = storyState(0).dist
  for (let i = 0; i <= 2000; i++) {
    const s = storyState((i / 2000) * LAST)
    assert.ok(s.dist >= prev - 1e-9)
    if (s.wait > 0.99) assert.equal(s.dist, 0)
    prev = s.dist
  }
})

test("each chapter's event starts from nothing and is complete while its text can be read", () => {
  for (const narrow of [false, true]) {
    const at = (p: number) => storyState(p, narrow)
    assert.ok(at(1.05).lap < 0.01 && at(1.55).lap > 1.99 && at(1.4).spot > 0.99, "the defect comes back twice")
    assert.ok(at(5.1).chart < 0.05 && at(5.32).chart > 0.99 && at(5.6).chart > 0.99, "the results")
    assert.ok(at(6.05).mend < 0.01 && at(6.65).mend > 0.99, "the repaired panel")
    assert.ok(at(7).explode < 0.01 && at(7.6).explode > 0.99, "the layers")
  }
})

test("the booth's layers leave one at a time, from the top down, and the named one is the one that moves", () => {
  for (let i = 0; i <= 600; i++) {
    const out = layers(i / 600)
    assert.ok(out.filter((x) => x > 0.001 && x < 0.999).length <= 1)
    for (let k = 1; k < out.length; k++) assert.ok(out[k] <= out[k - 1])
    const moving = out.findIndex((x) => x > 0.02 && x < 0.98)
    if (moving >= 0) assert.equal(layerNow(i / 600), moving)
  }
  assert.equal(layerNow(0), -1)
})

test("yellow and green are never lit together at full strength", () => {
  for (let i = 0; i <= 2000; i++) {
    const s = storyState((i / 2000) * LAST)
    assert.ok(s.wait + s.ok <= 1.001)
  }
})

test("damping arrives at the goal and then reports rest", () => {
  const cur = storyState(0)
  const goal = placeState("review")
  let steps = 0
  while (damp(cur, goal, 5, 1 / 60)) assert.ok(++steps < 2000)
  assert.deepEqual(cur, goal)
  assert.ok(Object.keys(PLACES).length === 10)
})

const caps = { webgl: true, webgpu: true, reducedMotion: false, coarsePointer: false, width: 1440, cores: 16, memory: 32 }
test("quality tiers follow the device", () => {
  assert.equal(pickTier(caps), "high")
  assert.equal(pickTier({ ...caps, webgpu: false }), "medium")
  assert.equal(pickTier({ ...caps, cores: 4 }), "medium")
  assert.equal(pickTier({ ...caps, width: 390, coarsePointer: true }), "low")
  assert.equal(pickTier({ ...caps, reducedMotion: true }), "still")
  assert.equal(pickTier({ ...caps, webgl: false, webgpu: false }), "still")
})

test("the governor lowers quality for steady slowness, not for one long frame", () => {
  const g = governor(24, 10)
  for (let i = 0; i < 9; i++) assert.equal(g.push(16), "ok")
  assert.equal(g.push(200), "ok")
  for (let i = 0; i < 9; i++) g.push(40)
  assert.equal(g.push(40), "lower")
})

test("quality gives up a little resolution before any effect, and ends at the lowest", () => {
  const steps: Quality[] = []
  for (let q: Quality | null = { tier: "high", scale: 1 }; q; q = lowerQuality(q)) steps.push(q)
  assert.deepEqual(steps.map((q) => q.tier), ["high", "high", "medium", "medium", "low", "low"])
  assert.ok(steps.every((q, i) => (i % 2 ? q.scale < 1 && q.scale > 0.8 : q.scale === 1)))
})

test("no screen draws more than 60 pictures a second, or 30 at the calm pace, and the brisk pace returns at once", () => {
  for (const hertz of [60, 75, 90, 120, 144, 165, 240]) {
    for (const [gap, most] of [[BRISK, 60], [CALM, 30]]) {
      const due = pacer()
      let drawn = 0
      for (let i = 0; i < hertz * 10; i++) if (due((i * 1000) / hertz, gap)) drawn++
      assert.ok(drawn <= most * 10 + 1 && drawn >= most * 10 - 2, `${hertz} Hz: ${drawn / 10} a second`)
    }
  }
  const due = pacer()
  assert.ok(due(0, CALM))
  assert.ok(!due(12, CALM))
  assert.ok(due(17, BRISK))
})

test("the inspection tunnel is in the picture from the last window of chapter 4 until its lights become the results", () => {
  for (const narrow of [false, true])
    for (let p = 4.83; p <= 5.2; p += 0.005) {
      const s = storyState(p, narrow)
      const len = (v: number[]) => Math.hypot(...v)
      const look = [s.tx - s.px, s.ty - s.py, s.tz - s.pz]
      // the angle to the nearest of its eight arches, against half the picture's height (it is at least as wide as that is high, or a phone)
      const best = Math.min(...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const to = [10.5 + i * 1.5 - s.px, 1.5 - s.py, -s.pz]
        return Math.acos((to[0] * look[0] + to[1] * look[1] + to[2] * look[2]) / len(to) / len(look))
      }))
      assert.ok((best * 180) / Math.PI < s.fov / 2, `nothing to see at ${p.toFixed(3)}`)
    }
})
