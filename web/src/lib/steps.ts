import { nodeLabel } from "./graph"
import type { Step } from "./types"

const owner = (s: Step) => (s.namespace ? nodeLabel(s.namespace.split(":")[0]) : null)

/** One line that says what a step did, for the scrubber and the node panel. */
export function describeStep(s: Step): string {
  const who = owner(s)
  switch (s.kind) {
    case "run_started":
      return s.payload.mode === "resume" ? "Run resumed after a decision" : "Run started"
    case "run_finished":
      return `Run finished: ${String(s.payload.status ?? "").replaceAll("_", " ")}`
    case "run_failed":
      return `Run failed: ${String(s.payload.error ?? "")}`
    case "interrupt":
      return "Paused for human review"
    case "tool_call":
      return `${who}: calls ${String(s.payload.tool)}${s.payload.via === "a2a" ? " (remote agent, A2A)" : ""}`
    case "tool_result":
      // A remote agent's results arrive after its call returns, without per-tool timing.
      return `${who}: ${String(s.payload.tool)} ${s.payload.ok ? "returned" : "failed"}${
        s.payload.duration_ms == null ? (s.payload.via === "a2a" ? " (via A2A)" : "") : ` in ${String(s.payload.duration_ms)} ms`
      }`
    case "node":
      return who ? `${who}: ${nodeLabel(s.node).toLowerCase()} step` : `${nodeLabel(s.node)} done`
    default:
      return s.kind
  }
}

export const KIND_COLOR: Record<string, string> = {
  run_started: "bg-foreground/50",
  run_finished: "bg-foreground/50",
  run_failed: "bg-st-fail",
  interrupt: "bg-st-wait",
  tool_call: "bg-st-run",
  tool_result: "bg-st-run/60",
  node: "bg-st-ok/70",
}
