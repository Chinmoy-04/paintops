import { MousePointerClickIcon } from "lucide-react"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { clock, pretty } from "@/lib/format"
import { NODE_INFO, nodeLabel, type RunView } from "@/lib/graph"
import { describeStep, KIND_COLOR } from "@/lib/steps"
import type { Step } from "@/lib/types"
import { cn } from "@/lib/utils"

const STATE_TEXT = {
  idle: "Not reached yet",
  running: "Running",
  done: "Done",
  waiting: "Waiting for a reviewer",
  skipped: "Not planned for this defect",
  failed: "Failed",
}

/** What the selected node did, step by step, up to the replay position. */
export function NodePanel({ run, selected, steps, upto }: { run: RunView; selected: string | null; steps: Step[]; upto: number }) {
  if (!selected) {
    const current = upto > 0 ? steps[upto - 1] : undefined
    return (
      <div className="flex flex-col gap-4">
        <Empty className="border border-dashed border-border p-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MousePointerClickIcon />
            </EmptyMedia>
            <EmptyTitle>Select a node</EmptyTitle>
            <EmptyDescription>Click a zone on the graph to see its steps, tool calls and outputs at the replay position.</EmptyDescription>
          </EmptyHeader>
        </Empty>
        {current && (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Step at the replay position</h3>
            <StepItem step={current} open />
          </div>
        )}
      </div>
    )
  }
  const view = run.nodes.get(selected)
  const info = NODE_INFO[selected]
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-base font-semibold">{nodeLabel(selected)}</h3>
        {info && <p className="text-sm text-muted-foreground">{info.job}</p>}
        <p className="text-xs">
          {STATE_TEXT[view?.state ?? "idle"]}
          {view && view.visits > 1 ? `, ran ${view.visits} times` : ""}
          {view?.toolCalls ? `, ${view.toolCalls} tool calls` : ""}
        </p>
      </div>
      {view && view.steps.length > 0 ? (
        <ol className="flex flex-col gap-2">
          {view.steps.map((s, i) => (
            <li key={s.seq}>
              <StepItem step={s} open={i === view.steps.length - 1 && s.kind !== "node"} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">No steps from this node at this point of the run.</p>
      )}
    </div>
  )
}

function StepItem({ step, open = false }: { step: Step; open?: boolean }) {
  const p = step.payload
  return (
    <details open={open} className="group rounded-sm border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs">
        <span className={cn("size-2 shrink-0 rounded-[1px]", KIND_COLOR[step.kind])} aria-hidden />
        <span className="tabular text-muted-foreground">#{step.seq}</span>
        <span className="min-w-0 flex-1 truncate">{describeStep(step)}</span>
        <span className="tabular text-muted-foreground">{clock(step.ts)}</span>
      </summary>
      <div className="border-t border-border px-3 py-2">
        {step.kind === "tool_call" ? (
          <Code label="Arguments" value={p.args} />
        ) : step.kind === "tool_result" ? (
          <Code label="Result" value={p.summary} />
        ) : (
          <Code label="Payload" value={p} />
        )}
      </div>
    </details>
  )
}

function Code({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <pre className="max-h-72 overflow-auto rounded-sm bg-background p-2 font-mono text-[0.72rem] leading-relaxed whitespace-pre-wrap break-words">
        {pretty(value)}
      </pre>
    </div>
  )
}
