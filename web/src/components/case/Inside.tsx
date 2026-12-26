import { ChevronDownIcon, ExternalLinkIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { StageMap } from "@/components/case/StageMap"
import { FlowGraph } from "@/components/graph/FlowGraph"
import { AgentPanel } from "@/components/investigation/AgentPanel"
import { Row, Says } from "@/components/investigation/Row"
import { FindingsPanel } from "@/components/investigation/FindingsPanel"
import { NodePanel } from "@/components/investigation/NodePanel"
import { Scrubber } from "@/components/investigation/Scrubber"
import { TimeTravelPanel } from "@/components/investigation/TimeTravelPanel"
import { WriteControls } from "@/components/read-only"
import { Term } from "@/components/Term"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { deriveRun } from "@/lib/graph"
import type { Playback } from "@/lib/playback"
import type { RunSource } from "@/lib/run-source"
import { cn } from "@/lib/utils"

/** Everything behind the summary: each step with its raw values, the findings, the agents' memory and plan, and what-if runs. */
export function Inside({ run, playback }: { run: RunSource; playback: Playback }) {
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby="inside" className="panel min-w-0">
      <h2 id="inside">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-14 w-full items-center justify-between gap-4 rounded-lg px-5 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
        >
          <span>
            <span className="block text-lg font-semibold">Look inside the run</span>
            <span className="block text-sm text-muted-foreground">Every step, tool call and raw value, the agents' memory, and what-if runs</span>
          </span>
          <ChevronDownIcon className={cn("size-5 shrink-0 transition-transform duration-200", open && "rotate-180")} aria-hidden />
        </button>
      </h2>
      {open && <Details run={run} playback={playback} />}
    </section>
  )
}

function Details({ run, playback }: { run: RunSource; playback: Playback }) {
  const [selected, setSelected] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const { graph, steps, detail: d } = run
  const view = useMemo(() => (graph ? deriveRun(graph, steps, playback.at) : null), [graph, steps, playback.at])
  return (
    <Tabs defaultValue="steps" className="gap-0 border-t border-border">
      <div className="flex flex-wrap items-center justify-between gap-3 overflow-x-auto px-5 py-3">
        <TabsList>
          <TabsTrigger value="steps">Steps</TabsTrigger>
          <TabsTrigger value="findings">Findings</TabsTrigger>
          <TabsTrigger value="agents">Agents</TabsTrigger>
          <TabsTrigger value="time">What-if</TabsTrigger>
        </TabsList>
        {!run.recorded && d && (
          <p className="flex gap-4 text-sm">
            <a href={`#/retrieval/${run.id}`} className="underline underline-offset-4">
              How it searched
            </a>
            {d.trace_url && (
              <a href={d.trace_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 underline underline-offset-4">
                Trace
                <ExternalLinkIcon className="size-3.5" aria-hidden />
              </a>
            )}
          </p>
        )}
      </div>
      <TabsContent value="steps">
        <Scrubber steps={steps} playback={playback} live={run.state === "live"} />
        <div className="grid gap-5 p-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-3">
            <ToggleGroup value={[all ? "all" : "taken"]} onValueChange={(v: string[]) => v[0] && setAll(v[0] === "all")} variant="outline" size="sm" aria-label="Which steps">
              <ToggleGroupItem value="taken">The way this run took</ToggleGroupItem>
              <ToggleGroupItem value="all">Every possible path</ToggleGroupItem>
            </ToggleGroup>
            {!graph || !view ? (
              <Skeleton className="h-80" />
            ) : all ? (
              <FlowGraph shape={graph} run={view} selected={selected} onSelect={setSelected} className="h-[70svh] min-h-96" />
            ) : (
              <StageMap shape={graph} run={view} selected={selected} onSelect={setSelected} />
            )}
          </div>
          <div className="min-w-0">{view && <NodePanel run={view} selected={selected} steps={steps} upto={playback.at} />}</div>
        </div>
      </TabsContent>
      <TabsContent value="findings">
        {d ? <FindingsPanel detail={d} /> : <Skeleton className="m-5 h-60" />}
      </TabsContent>
      <TabsContent value="agents">
        <AgentPanel id={run.id} refreshKey={`${d?.updated_at}-${steps.length}`} known={run.recorded?.agent} />
      </TabsContent>
      <TabsContent value="time">
        <Row name={<Term id="fork">Fork</Term>}>
          <Says>Copy this run from any step, change a fact, and compare the two.</Says>
          <p className="text-muted-foreground">
            {run.recorded ? "This needs a live run: a recording cannot be changed." : "The original stays as it is. A copy cannot be approved and is not remembered."}
          </p>
        </Row>
        {run.recorded ? null : d ? (
          <WriteControls>
            <TimeTravelPanel detail={d} running={run.state === "live"} />
          </WriteControls>
        ) : (
          <Skeleton className="m-5 h-60" />
        )}
      </TabsContent>
    </Tabs>
  )
}
