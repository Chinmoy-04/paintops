import { CheckIcon, ChevronRightIcon, HandIcon, OctagonXIcon } from "lucide-react"
import { Spinner } from "@/components/ui/spinner"
import { isTerm, TERMS } from "@/content/terms"
import { isTerminal, nodeLabel, type NodeState, type RunView } from "@/lib/graph"
import type { GraphShape } from "@/lib/types"
import { cn } from "@/lib/utils"

/** The graph's nodes under the five stages of the progress line. `side`: shown only when this run went there. */
const ROWS: { title: string; note?: string; nodes: string[]; side: string[] }[] = [
  { title: "Report", nodes: ["intake", "classify_defect", "triage", "recall_memory", "plan_investigation"], side: ["label_image", "record_invalid", "record_no_defect"] },
  { title: "Evidence", note: "at the same time", nodes: ["environment_agent", "equipment_agent", "process_agent", "history_agent"], side: [] },
  { title: "Test", nodes: ["synthesise", "critique", "route_decision"], side: ["record_observation"] },
  { title: "Decision", nodes: ["draft_ticket", "human_review"], side: [] },
  { title: "Result", nodes: ["create_ticket", "notify"], side: ["record_rejection"] },
]
const KNOWN = new Set(ROWS.flatMap((r) => [...r.nodes, ...r.side]))

const LOOK: Record<NodeState, string> = {
  idle: "border-border text-muted-foreground",
  skipped: "border-dashed border-border text-muted-foreground",
  running: "border-st-run run-pulse",
  done: "border-st-ok/60",
  waiting: "border-st-wait flagged",
  failed: "border-st-fail",
}
const STATE: Record<NodeState, string> = { idle: "not reached", skipped: "not needed", running: "working", done: "done", waiting: "waits for a person", failed: "failed" }

type Props = { shape: GraphShape; run: RunView; selected: string | null; onSelect: (id: string | null) => void }

/** The way this run took through the graph, in reading order. Each step opens what it did. */
export function StageMap({ shape, run, selected, onSelect }: Props) {
  const has = new Set(shape.nodes.map((n) => n.id))
  const visited = (id: string) => (run.nodes.get(id)?.state ?? "idle") !== "idle"
  // a node the backend gained since: never hidden, only not sorted in
  const others = shape.nodes.map((n) => n.id).filter((id) => !KNOWN.has(id) && !isTerminal(id))
  const rows = [...ROWS, ...(others.length ? [{ title: "Other", nodes: others, side: [] }] : [])]
  return (
    <ol className="flex flex-col">
      {rows.map((row) => {
        // where a side step was taken, it stands beside the usual ones
        const ids = [...row.nodes, ...row.side.filter(visited)].filter((id) => has.has(id))
        return (
          <li key={row.title} className="grid gap-x-4 gap-y-2 border-t border-border py-3 first:border-t-0 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
            <h3 className="pt-1.5 text-sm font-semibold">
              {row.title}
              {row.note && <span className="block text-sm font-normal text-muted-foreground">{row.note}</span>}
            </h3>
            <ol className={cn("flex flex-wrap items-stretch gap-y-2", row.note ? "gap-x-2" : "gap-x-0.5")}>
              {ids.map((id, i) => {
                const view = run.nodes.get(id)
                const state = view?.state ?? "idle"
                return (
                  <li key={id} className="flex items-center">
                    {i > 0 && !row.note && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                    <button
                      type="button"
                      aria-pressed={selected === id}
                      onClick={() => onSelect(selected === id ? null : id)}
                      className={cn(
                        "flex min-h-11 flex-col items-start justify-center rounded-md border bg-popover px-3 py-1.5 text-left outline-none transition-colors duration-200 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/60",
                        LOOK[state],
                        selected === id && "flagged [--flag-color:var(--foreground)]",
                      )}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-medium">
                        {nodeLabel(id)}
                        {state === "done" && <CheckIcon className="size-3.5 text-st-ok" aria-hidden />}
                        {state === "running" && <Spinner aria-hidden className="size-3.5 text-st-run" />}
                        {state === "waiting" && <HandIcon className="size-3.5 text-st-wait" aria-hidden />}
                        {state === "failed" && <OctagonXIcon className="size-3.5 text-st-fail" aria-hidden />}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        {isTerm(id) ? TERMS[id].plain : STATE[state]}
                        {view && view.visits > 1 && `, ${view.visits} times`}
                        <span className="sr-only">, {STATE[state]}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </li>
        )
      })}
    </ol>
  )
}
