import { useQuery } from "@tanstack/react-query"
import { ArrowRightIcon, RepeatIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { WayMap } from "@/components/graph/WayMap"
import { ErrorNote } from "@/components/page"
import { Term } from "@/components/Term"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { isTerm } from "@/content/terms"
import { api } from "@/lib/api"
import { NODE_INFO, nodeLabel } from "@/lib/graph"
import { WAYS } from "@/lib/paths"
import type { GraphShape } from "@/lib/types"
import { cn } from "@/lib/utils"

/** The graph every investigation runs: choose what happens to a report, and its way lights up. */
export function Workflows() {
  const graph = useQuery({ queryKey: ["graph"], queryFn: api.graph, staleTime: Infinity })
  const [id, setId] = useState("approved")
  const [step, setStep] = useState<string | null>(null)
  const way = WAYS.find((w) => w.id === id)!
  return (
    <div className="grid gap-x-8 gap-y-6 px-5 pt-10 pb-10 md:pt-14 lg:px-8 xl:grid-cols-[23rem_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <h1 className="display text-[clamp(1.9rem,3.1vw,2.9rem)] text-paint">Workflows</h1>
        <p className="text-base text-pretty">What can happen to a report? Every investigation runs through this one graph. Choose an ending to see its way.</p>
        <ul className="panel overflow-hidden" aria-label="Endings">
          {WAYS.map((w) => (
            <li key={w.id} className="border-t border-border first:border-t-0">
              <button type="button" aria-pressed={w.id === id} onClick={() => setId(w.id)} className={cn("flex w-full flex-col gap-0.5 px-4 py-2.5 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset", w.id === id && "bg-accent")}>
                <span className={cn("text-base font-semibold", w.id === id && "text-paint")}>{w.label}</span>
                {w.id === id && <span className="text-sm">{w.why}</span>}
              </button>
            </li>
          ))}
        </ul>
        {graph.data && (step ? <StepPanel id={step} shape={graph.data.specialists[step.replace(/_agent$/, "")]} onClose={() => setStep(null)} /> : (
          <p className="text-sm text-muted-foreground">Dashed lines are choices the run makes on its way. Select a step to read what it does.</p>
        ))}
      </div>
      {graph.isError ? <ErrorNote error={graph.error} /> : !graph.data ? <Skeleton className="h-[46rem]" /> : <WayMap shape={graph.data} way={way} selected={step} onSelect={setStep} />}
    </div>
  )
}

/** One step: what it does, its name in the code and, for a specialist, the small graph inside it. */
function StepPanel({ id, shape, onClose }: { id: string; shape: GraphShape | undefined; onClose: () => void }) {
  return (
    <section aria-labelledby="step" aria-live="polite" className="panel flex flex-col gap-2 p-4 max-xl:fixed max-xl:inset-x-3 max-xl:bottom-3 max-xl:z-30 max-xl:ml-auto max-xl:max-w-md">
      <div className="flex items-start justify-between gap-3">
        <h2 id="step" className="text-lg font-semibold">{nodeLabel(id)}</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}><XIcon /></Button>
      </div>
      <p>{NODE_INFO[id]?.job}</p>
      {shape && (
        <div className="flex flex-col gap-2 text-sm">
          <p>Inside, it is a small graph of its own. It asks for tools at most four times and keeps its notes to itself.</p>
          <ol className="flex flex-wrap items-center gap-2">
            {shape.nodes.filter((n) => !n.id.startsWith("__")).map((n, i) => (
              <li key={n.id} className="flex items-center gap-2">
                {i > 0 && (shape.edges.some((e) => e.source === n.id && e.target === shape.nodes.filter((x) => !x.id.startsWith("__"))[i - 1].id) ? <RepeatIcon className="size-4 text-st-run" aria-label="back and forth with" /> : <ArrowRightIcon className="size-4 text-st-run" aria-label="then" />)}
                <span className="rounded-md bg-accent px-2 py-1">{isTerm(n.id) ? <Term id={n.id} /> : n.id}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <p className="font-mono text-sm text-muted-foreground">{id}</p>
    </section>
  )
}
