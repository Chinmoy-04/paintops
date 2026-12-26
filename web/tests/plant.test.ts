import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { boothState, byUrgency, levelsOf, METRICS, sayAir, sayPlant, shortState, SIGN, ticketTitle } from "../src/lib/plant.ts"
import type { Booth, InvestigationSummary } from "../src/lib/types.ts"
import { BOOTH_VIEWS, closeUp, controlState, placeState, type BoothView } from "../src/world/stations.ts"
import { P, readouts } from "../sims/booth/kin.js"

const py = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
const air = { ts: "2026-10-30T12:00:00", temperature_c: 23.2, humidity_pct: 51, airflow_m_s: 2.09, filter_dp_pa: 129 }
const booth = (patch: Partial<Booth> = {}, t: Partial<typeof air> = {}): Booth => ({ booth_id: "BOOTH-03", plant_id: "PLANT-01", production_line: "PAINT-LINE-01", booth_type: "clear", events_total: 3, last_event_at: null, awaiting_approval: 0, latest_telemetry: { ...air, ...t }, ...patch })
const run = (status: string, patch: Partial<InvestigationSummary> = {}): InvestigationSummary => ({ investigation_id: status, event_id: "e", status, severity: "high", recurrence_count: 1, booth_id: "BOOTH-03", defect_type: "orange_peel", created_at: "2026-12-24T00:00:00", ...patch })

test("the limits are the environment specialist's own", () => {
  const src = /DEMO_SIGNAL_DELTAS = \{([^}]+)\}/.exec(py("app/graph/specialists/environment.py"))![1]
  const deltas = Object.fromEntries([...src.matchAll(/"(\w+)": (-?[\d.]+)/g)].map((m) => [m[1], Number(m[2])]))
  assert.deepEqual(Object.fromEntries(METRICS.map((m) => [m.id, m.drift])), deltas)
})

test("normal is what the synthetic plant produces", () => {
  const seed = py("app/database/seed.py")
  const centre = (name: string) => Number(new RegExp(`${name} = ([\\d.]+) \\+`).exec(seed)![1])
  const normal = Object.fromEntries(METRICS.map((m) => [m.id, m.normal]))
  assert.equal(normal.temperature_c, centre("temp"))
  assert.equal(normal.humidity_pct, centre("humidity"))
  assert.equal(normal.airflow_m_s, centre("airflow"))
  const climb = Number(/filter_dp = [\d.]+ \+ ([\d.]+) \*/.exec(seed)![1])
  assert.equal(normal.filter_dp_pa, centre("filter_dp") + climb / 2)
})

test("only the harmful direction counts as outside normal", () => {
  const off = (t: Partial<typeof air>) => levelsOf({ ...air, ...t }).filter((l) => l.isOff).map((l) => l.id)
  assert.deepEqual(off({}), [])
  assert.deepEqual(off({ humidity_pct: 70.8, airflow_m_s: 1.72 }), ["humidity_pct", "airflow_m_s"])
  assert.deepEqual(off({ humidity_pct: 30, airflow_m_s: 2.6, filter_dp_pa: 20 }), [])
  assert.deepEqual(levelsOf(null), [])
})

test("a booth's state: running, then a person, then a failure, then its air", () => {
  assert.equal(boothState(booth({ awaiting_approval: 1 }), [run("processing")], 1), "running")
  assert.equal(boothState(booth(), [run("processing")], 0), "ok") // left behind by a restart
  assert.equal(boothState(booth({ awaiting_approval: 1 }, { humidity_pct: 80 }), [run("failed")], 0), "waiting")
  assert.equal(boothState(booth(), [run("awaiting_label")], 0), "waiting")
  assert.equal(boothState(booth({}, { humidity_pct: 80 }), [run("failed"), run("approved")], 0), "failed")
  assert.equal(boothState(booth({}, { humidity_pct: 80 }), [run("approved"), run("failed")], 0), "drift")
  assert.equal(boothState(booth({ booth_id: "BOOTH-01" }), [run("failed")], 1), "ok")
  assert.equal(SIGN.ok, null)
})

test("the words fit the state", () => {
  assert.equal(shortState(booth({ awaiting_approval: 2 }), "waiting"), "2 to review")
  assert.equal(shortState(booth({}, { humidity_pct: 80, airflow_m_s: 1.7 }), "drift"), "humidity high +1")
  assert.equal(sayAir(booth({}, { humidity_pct: 80, airflow_m_s: 1.7 })), "Humidity is high and airflow is low.")
  assert.equal(sayAir(booth()), null)
  assert.equal(sayPlant(0, 0, 0, 0), "Nothing waits for you. All booths are normal.")
  assert.equal(sayPlant(0, 0, 1, 0), "Nothing waits for you. 1 booth is outside normal.")
  assert.equal(sayPlant(2, 1, 1, 0), "2 cases wait for your decision and 1 photo needs a name.")
  assert.equal(ticketTitle("[SYNTHETIC] Inspect orange_peel at BOOTH-03 (rev 1)"), "Inspect orange peel at Booth 3 (revision 1)")
})

test("the most serious case comes first, then the one that has waited longest", () => {
  const rows = [run("a", { severity: "medium", created_at: "1" }), run("b", { created_at: "3" }), run("c", { created_at: "2" }), run("d", { severity: null, created_at: "0" })]
  assert.deepEqual(rows.sort(byUrgency).map((r) => r.status), ["c", "b", "a", "d"])
})

test("the close-up's camera stays above the floor and on the open side of the booth, however far it is dragged", () => {
  for (const view of Object.keys(BOOTH_VIEWS) as BoothView[])
    for (let x = -4; x <= 4; x += 0.1)
      for (const y of [-2, -0.3, 0, 0.6, 2]) {
        const s = closeUp(view, { x, y })
        assert.ok(s.py > 0.3 && s.pz >= -1.6, `${view} ${x} ${y}`)
      }
})

test("the control room leans toward the selected booth and stays above the plant", () => {
  const s = placeState("control")
  for (let i = 1; i <= 9; i++) assert.ok(Math.abs(controlState(`BOOTH-0${i}`).tx - s.tx) < 3)
  assert.deepEqual(controlState(null), s)
})

test("the line speed changes the film as the booth's maths says", () => {
  assert.equal(readouts(P.nominal, "clear").filmState, "ok")
  assert.equal(readouts(7, "clear").filmState, "thin")
  assert.equal(readouts(1.5, "clear").filmState, "heavy")
})
