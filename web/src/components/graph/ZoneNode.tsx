import { Handle, Position, type Node, type NodeProps } from "@xyflow/react"
import { CheckIcon, HandIcon, OctagonXIcon } from "lucide-react"
import { motion } from "motion/react"
import { isTerminal, nodeLabel, type NodeState } from "@/lib/graph"
import { cn } from "@/lib/utils"

export type ZoneData = {
  id: string
  state: NodeState
  visits: number
  toolCalls: number
  selected: boolean
  note?: string
}
export type ZoneNodeType = Node<ZoneData, "zone">

const BORDER: Record<NodeState, string> = {
  idle: "border-border text-muted-foreground",
  skipped: "border-dashed border-border text-muted-foreground/60",
  running: "border-st-run text-foreground run-pulse",
  done: "border-st-ok/45 text-foreground",
  waiting: "border-st-wait text-foreground tape",
  failed: "border-st-fail text-foreground",
}

function stateLine(d: ZoneData): string {
  switch (d.state) {
    case "running":
      return d.toolCalls ? `running, ${d.toolCalls} tool call${d.toolCalls > 1 ? "s" : ""}` : "running"
    case "waiting":
      return "waiting for a reviewer"
    case "done":
      return d.toolCalls ? `done, ${d.toolCalls} tool call${d.toolCalls > 1 ? "s" : ""}` : "done"
    case "skipped":
      return "not planned"
    case "failed":
      return "failed"
    default:
      return d.note ?? "not reached"
  }
}

const hidden = "!size-1.5 !min-h-0 !min-w-0 !border-0 !bg-transparent"

/** A graph node drawn as a floor zone: taped corners mark the one that needs a human. */
export function ZoneNode({ data }: NodeProps<ZoneNodeType>) {
  if (isTerminal(data.id)) {
    return (
      <div className="flex flex-col items-center" title={nodeLabel(data.id)}>
        <Handle type="target" position={Position.Top} className={hidden} />
        <div
          className={cn(
            "size-3.5 rounded-full border-2",
            data.state === "done" ? "border-st-ok bg-st-ok/30" : "border-muted-foreground/50",
          )}
        />
        <Handle type="source" position={Position.Bottom} className={hidden} />
      </div>
    )
  }
  return (
    <motion.div
      layout={false}
      initial={false}
      animate={{ scale: data.state === "running" ? 1.03 : 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 24 }}
      className={cn(
        "w-[172px] rounded-sm border bg-card px-3 py-2 shadow-[0_2px_8px_oklch(0_0_0/0.25)] transition-colors duration-200",
        BORDER[data.state],
        data.selected && "tape outline outline-1 outline-offset-2 outline-foreground/40 [--tape-color:var(--foreground)]",
      )}
    >
      <Handle type="target" position={Position.Top} className={hidden} />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{nodeLabel(data.id)}</span>
        {data.state === "done" && <CheckIcon className="size-3.5 shrink-0 text-st-ok" aria-label="done" />}
        {data.state === "waiting" && <HandIcon className="size-3.5 shrink-0 text-st-wait" aria-label="waiting" />}
        {data.state === "failed" && <OctagonXIcon className="size-3.5 shrink-0 text-st-fail" aria-label="failed" />}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{stateLine(data)}</span>
        {data.visits > 1 && <span className="tabular shrink-0 text-st-wait">x{data.visits}</span>}
      </div>
      <Handle type="source" position={Position.Bottom} className={hidden} />
    </motion.div>
  )
}
