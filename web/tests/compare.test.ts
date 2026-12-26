import assert from "node:assert/strict"
import { test } from "node:test"
import { changesOf, verdict, type Side } from "../src/lib/compare.ts"

const side = (o: { status?: string; severity?: string; route?: string; draft?: boolean }): Side =>
  ({
    detail: { status: o.status ?? "approved", findings: [], recurrence_count: 3, severity: null, ticket_draft: o.draft ? { title: "x" } : null, event: null },
    agent: { severity: o.severity ?? "high", route: o.route ?? "action_required", recurrence_count: 3, reviewed_findings: [], event: { defect_type: "fisheye_craters", model_confidence: 0.95, telemetry: { humidity_pct: 52 } } },
  }) as unknown as Side

test("what was changed shows the original's value beside the new one", () => {
  assert.deepEqual(changesOf(side({}), { event: { telemetry: { humidity_pct: 50 } }, recurrence_count: 1 }, null), [
    { what: "Humidity", from: "52 %", to: "50 %" },
    { what: "Times seen in the last hour", from: "3", to: "1" },
  ])
  assert.deepEqual(changesOf(side({}), null, ["a", "a"]), [])
  assert.equal(changesOf(side({}), null, ["a", "b"]).length, 1)
})

test("the verdict says whether the result changed", () => {
  const watched = side({ status: "monitored", severity: "medium", route: "monitor" })
  assert.equal(verdict(side({}), watched), "Yes. The original asks for action, the copy is only watched.")
  assert.match(verdict(side({}), side({ severity: "critical", status: "awaiting_approval" })), /^Partly\..*critical instead of high/)
  assert.match(verdict(side({}), side({ status: "awaiting_approval" })), /^No\./)
  assert.match(verdict(side({}), side({ status: "processing" })), /still running/)
})
