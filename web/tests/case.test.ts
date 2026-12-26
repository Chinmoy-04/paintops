import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { nextScenario, SCENARIOS } from "../src/content/story.ts"
import { TERMS } from "../src/content/terms.ts"
import { concludes, endOfStage, likelyReason, readCase, readingsOf, sayCritic, sayNow, stagesOf, viewOf } from "../src/lib/case.ts"
import type { Step } from "../src/lib/types.ts"
import { boothPlace, caseLit, caseState, CHANNELS, plantState, type Moment } from "../src/world/stations.ts"

const runs = new URL("../public/runs/", import.meta.url)
const load = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, runs), "utf8"))
const orange = load("booth03_orange_peel")
const start: Step[] = orange.start.steps
const after = (path: string): Step[] => {
  const parts = path.split("/")
  return [...start, ...parts.flatMap((_, i) => orange.after[parts.slice(0, i + 1).join("/")].steps)]
}

test("a run is told in order: report, evidence, challenge, waiting for a person", () => {
  const seen: Moment[] = []
  for (let i = 1; i <= start.length; i++) {
    const { moment } = readCase(start, i)
    if (seen.at(-1) !== moment) seen.push(moment)
  }
  assert.deepEqual(seen, ["report", "evidence", "challenge", "waiting"])
})

test("every moment of every recorded run has a sentence, five stages and one current stage at most", () => {
  for (const file of readdirSync(runs)) {
    const steps: Step[] = load(file.replace(".json", "")).start.steps
    for (let i = 0; i <= steps.length; i++) {
      const c = readCase(steps, i)
      const { now, why } = sayNow(c)
      assert.ok(now.length > 10 && why.length > 10)
      assert.doesNotMatch(now + why, /undefined|null|NaN|_/)
      const stages = stagesOf(c)
      assert.equal(stages.length, 5)
      assert.ok(stages.filter((s) => s.state === "now").length <= 1)
    }
  }
})

test("the page agrees with what the API stored", () => {
  const c = readCase(start)
  const d = orange.start.detail
  assert.equal(c.recurrence, d.recurrence_count)
  assert.equal(c.severity, d.severity)
  assert.equal(c.cause, d.suspected_cause)
  assert.deepEqual(c.draft, d.ticket_draft)
  assert.deepEqual(c.specialists.map((s) => s.finding!.specialist).sort(), d.findings.map((f: { specialist: string }) => f.specialist).sort())
})

test("each decision ends as it was recorded", () => {
  const yes = readCase(after("approved"))
  assert.equal(yes.moment, "approved")
  assert.equal(yes.ticketId, orange.after.approved.detail.ticket.ticket_id)
  const no = readCase(after("rejected"))
  assert.equal(no.moment, "rejected")
  assert.equal(no.ticketId, null)
  const again = readCase(after("revise"))
  assert.equal(again.moment, "waiting")
  assert.equal(again.revisions, 1)
  assert.equal(readCase(after("revise/revise/approved")).moment, "approved")
  assert.equal(orange.after["revise/revise/revise"], undefined, "two revisions at most")
})

test("a quiet case is closed without asking a person", () => {
  const c = readCase(load("booth08_minor").start.steps)
  assert.equal(c.moment, "closed")
  assert.equal(stagesOf(c)[3].state, "skipped")
  assert.equal(likelyReason(c), null)
})

test("the reason names only readings that are out of the normal range", () => {
  const c = readCase(start)
  const env = c.specialists.find((s) => s.name === "environment")!.finding!
  const off = readingsOf(env, "orange_peel").filter((r) => r.off).map((r) => r.label)
  assert.deepEqual(off, ["Humidity", "Airflow", "Temperature"])
  assert.match(likelyReason(c)!, /^Humidity is up 20 points, airflow is down 0\.28 m\/s and spray nozzle service is overdue\.$/)
  assert.match(sayCritic(c)!, /nothing to correct/)
})

test("a finding from another model, without known tool results, is still shown", () => {
  const f = { specialist: "environment", status: "ok", hypothesis: "It is humid.", confidence: 0.8, evidence: [], tool_calls: [{ name: "compare_telemetry", args: {}, result: "text" }, { name: "new_tool", args: {} }] }
  assert.deepEqual(readingsOf(f, "orange_peel"), [])
})

test("every finding of every recorded run starts with a plain conclusion", () => {
  const said = (name: string) => Object.fromEntries(readCase(load(name).start.steps).specialists.map((s) => [s.name, concludes(s.name, s.finding!, load(name).start.detail.event.defect_type)]))
  assert.deepEqual(said("booth03_orange_peel"), {
    environment: "The air is more humid, slower and warmer than normal.",
    equipment: "Spray nozzle service is overdue and this defect is frequent here.",
    process: "The paint looks normal.",
    history: "Most reports here come from shift A.",
  })
  assert.equal(said("booth07_dust").environment, "The filter is more clogged than normal.")
  assert.equal(said("booth07_dust").history, "Other booths on this line have the defect too.")
  assert.equal(said("line02_fisheye").process, "The paint is too thin and the batch was changed 6 hours before.")
  for (const s of SCENARIOS) for (const line of Object.values(said(s.name))) assert.match(line!, /^[A-Z][^_]+\.$/)
  const env = orange.start.detail.findings.find((f: { specialist: string }) => f.specialist === "environment")
  assert.equal(concludes("environment", { ...env, confidence: 0.2 }, "orange_peel"), null, "weak, but with readings that are off: its own words")
})

test("results appear one by one while a specialist works", () => {
  const seen: string[] = []
  for (let i = 1; i <= start.length; i++) {
    const s = readCase(start, i).specialists.find((x) => x.name === "environment")
    if (s?.state !== "working") continue
    const h = readingsOf({ tool_calls: s.log }, "orange_peel").find((r) => r.label === "Humidity")
    const line = h ? `${h.value}|${h.normal}|${h.off}` : ""
    if (seen.at(-1) !== line) seen.push(line)
  }
  assert.deepEqual(seen, ["", "70 %||false", "70 %|normally 50 %|false", "70 %|normally 50 %|true"])
})

test("the end of a scenario offers the next one, and the last leads to the first", () => {
  assert.equal(nextScenario("scenario:booth03_orange_peel")?.name, "line02_fisheye")
  assert.equal(nextScenario(`scenario:${SCENARIOS.at(-1)!.name}`)?.name, SCENARIOS[0].name)
  assert.equal(nextScenario("synthetic_cv_inspection"), null)
})

test("a photo without a name yet has a sentence and no defect", () => {
  const step = (seq: number, kind: Step["kind"], node: string, payload: Step["payload"]): Step => ({ investigation_id: "x", seq, node, namespace: "", kind, payload, ts: null })
  const event = { ...start[1].payload.event as object, defect_type: null, model_confidence: null }
  const c = readCase([step(1, "run_started", "run", {}), step(2, "node", "intake", { event }), step(3, "node", "classify_defect", { event }), step(4, "interrupt", "label_image", {}), step(5, "run_finished", "run", {})])
  assert.equal(c.waitsFor, "label")
  assert.equal(viewOf(c, null).defect, null)
  assert.match(sayNow(c).now, /name the defect/)
  const photo = { ...event, image_id: "i" }
  const off = readCase([step(1, "node", "intake", { event: photo }), step(2, "node", "classify_defect", { event: photo, vision: { error: "Vision service failed" } }), step(3, "interrupt", "label_image", {})])
  assert.match(sayNow(off).now, /did not answer/)
})

test("the photo scenario: no name first, then the model's name, then an ordinary case that a person decides", () => {
  const { steps, detail } = load("booth06_photo").start
  const at = (node: string) => readCase(steps, steps.findIndex((s: Step) => s.kind === "node" && s.node === node) + 1)
  assert.equal(at("intake").photo, "new")
  assert.equal(viewOf(at("intake"), null).defect, null)
  assert.match(sayNow(at("intake")).now, /photo has arrived/)
  assert.equal(at("classify_defect").photo, "seen")
  assert.match(sayNow(at("classify_defect")).now, /named the defect: colour mismatch\./)
  assert.equal(readCase(steps).moment, "waiting")
  assert.equal(likelyReason(readCase(steps)), null, "the booth itself is healthy")
  assert.match(detail.image.image_url, /^data:image\/png;base64,/)
  assert.equal(readCase(start).photo, null)
})

test("the Demo lists the backend's scenarios, and each has a recorded run", () => {
  const names = [...app("services/scenarios.py").matchAll(/^ {4}"(\w+)": Scenario\(/gm)].map((m) => m[1])
  assert.deepEqual(SCENARIOS.map((s) => s.name), names)
  assert.deepEqual(readdirSync(runs).map((f) => f.replace(".json", "")).sort(), [...names].sort())
})

test("a stage of the progress line leads to the end of that stage", () => {
  const steps = after("approved")
  assert.equal(readCase(steps, endOfStage(steps, "decision")).moment, "waiting")
  assert.equal(readCase(steps, endOfStage(steps, "result")).moment, "approved")
  assert.equal(readCase(steps, endOfStage(steps, "report")).moment, "evidence")
})

test("the booth is dark only while agents work or wait, and lights yellow, green or red one at a time", () => {
  const moments: Moment[] = ["report", "evidence", "challenge", "waiting", "approved", "rejected", "closed", "failed"]
  for (const moment of moments)
    for (const narrow of [false, true]) {
      const s = caseState({ moment, defect: "orange_peel", busy: [], done: [], focus: null }, narrow)
      for (const ch of CHANNELS) assert.ok(Number.isFinite(s[ch]))
      assert.equal(s.day, caseLit(moment) ? 1 : 0)
      assert.ok(s.wait + s.ok + s.fail <= 1)
      if (s.xray > 0.5) assert.equal(s.day, 0)
      if (moment === "waiting") assert.equal(s.dist, 0)
    }
  const v = viewOf(readCase(start, endOfStage(start, "report")), "env")
  assert.deepEqual([...v.busy].sort(), ["env", "equip", "hist", "proc"])
  assert.equal(caseState(v).env, 1)
  assert.equal(caseState(v).equip, 0)
})

test("every scenario's booth has a place, and the camera stays above the roofs on its way there", () => {
  assert.deepEqual(boothPlace("BOOTH-03"), { x: 1, z: 9 })
  assert.deepEqual(boothPlace("BOOTH-05"), { x: -15, z: 0 })
  assert.equal(boothPlace("BOOTH-10"), null)
  for (const { booth } of SCENARIOS) assert.ok(boothPlace(booth) && plantState(booth, true).py > 10)
})

// ---------------------------------------------------------------- the explanations

const app = (path: string) => readFileSync(new URL(`../../app/${path}`, import.meta.url), "utf8")

test("every defect, graph step and tool of the backend is explained", () => {
  const defects = [...app("schemas/event.py").match(/DEFECT_TYPES[^(]*\(([^)]*)\)/)![1].matchAll(/"(\w+)"/g)].map((m) => m[1])
  const nodes = [...app("graph/builder.py").matchAll(/add_node\("(\w+)"/g)].map((m) => m[1])
  const files = readdirSync(new URL("../../app/graph/specialists/", import.meta.url)).filter((f) => f.endsWith(".py"))
  const tools = files.flatMap((f) => [...app(`graph/specialists/${f}`).matchAll(/@tool\s+def (\w+)/g)].map((m) => m[1]))
  assert.ok(defects.length === 6 && nodes.length > 12 && tools.length === 10, `${defects.length}, ${nodes.length}, ${tools.length}`)
  for (const id of [...defects, ...nodes, ...tools]) assert.ok(id in TERMS, `${id} has no explanation`)
})

test("explanations are short and complete", () => {
  for (const [id, t] of Object.entries(TERMS)) {
    assert.ok(t.label && t.plain && t.explain.endsWith("."), id)
    assert.ok(t.plain.length <= 60, `${id}: the plain words are too long`)
    assert.ok(t.explain.length <= 260, `${id}: the explanation is too long`)
  }
})
