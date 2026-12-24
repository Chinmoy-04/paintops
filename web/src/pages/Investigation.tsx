import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeftIcon, ExternalLinkIcon, GitForkIcon, OctagonXIcon, SearchCheckIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { AgentPanel } from "@/components/investigation/AgentPanel"
import { DecisionPanel } from "@/components/investigation/DecisionPanel"
import { FindingsPanel } from "@/components/investigation/FindingsPanel"
import { NodePanel } from "@/components/investigation/NodePanel"
import { Scrubber } from "@/components/investigation/Scrubber"
import { TimeTravelPanel } from "@/components/investigation/TimeTravelPanel"
import { FlowGraph } from "@/components/graph/FlowGraph"
import { ImagePanel } from "@/components/vision/ImagePanel"
import { ErrorNote, PageHeader } from "@/components/page"
import { WriteControls } from "@/components/read-only"
import { SeverityBadge, StatusBadge, SyntheticStamp } from "@/components/status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api } from "@/lib/api"
import { words } from "@/lib/format"
import { deriveRun } from "@/lib/graph"
import { useInvestigationStream, type StreamState } from "@/lib/sse"
import { cn } from "@/lib/utils"

type Panel = "node" | "image" | "findings" | "agents" | "review" | "time"

export function Investigation({ id }: { id: string }) {
  const qc = useQueryClient()
  const graph = useQuery({ queryKey: ["graph"], queryFn: api.graph, staleTime: Infinity })
  const detail = useQuery({ queryKey: ["investigation", id], queryFn: () => api.investigation(id) })
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["investigation", id] })
    for (const key of ["stats", "investigations", "tickets", "booths"]) qc.invalidateQueries({ queryKey: [key] })
  }
  const stream = useInvestigationStream(id, refresh)

  // null = follow the live end of the run; a number = replaying up to that step.
  const [cursor, setCursor] = useState<number | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  // null = automatic: the review tab while a draft waits for a human, the image tab while
  // the image waits for a label, else the node tab.
  const [chosenPanel, setPanel] = useState<Panel | null>(null)
  const upto = cursor ?? stream.steps.length
  const run = useMemo(
    () => (graph.data ? deriveRun(graph.data, stream.steps, upto) : undefined),
    [graph.data, stream.steps, upto],
  )

  const status = detail.data?.status
  const panel: Panel = chosenPanel ?? (status === "awaiting_approval" ? "review" : status === "awaiting_label" ? "image" : "node")

  if (detail.isError) {
    return (
      <div className="p-8">
        <ErrorNote error={detail.error} />
      </div>
    )
  }
  const d = detail.data
  const title = d?.event ? `${words(d.event.defect_type)} at ${d.event.booth_id}` : "Investigation"

  return (
    <div className="flex min-h-dvh flex-col">
      <PageHeader
        title={title.charAt(0).toUpperCase() + title.slice(1)}
        meta={
          d ? (
            <>
              <a href="#/review" className="flex items-center gap-1 hover:text-foreground">
                <ArrowLeftIcon className="size-3.5" aria-hidden />
                Inbox
              </a>
              <StatusBadge status={d.status} />
              <SeverityBadge severity={d.severity} />
              {d.fork_of && (
                <a href={`#/compare/${d.fork_of}/${id}`} className="flex items-center gap-1 text-st-wait hover:text-foreground">
                  <GitForkIcon className="size-3.5" aria-hidden />
                  Fork of {d.fork_of.slice(0, 8)}
                </a>
              )}
              {d.event && (
                <span className="tabular">
                  {d.event.event_id}, body {d.event.body_id}, model confidence {d.event.model_confidence.toFixed(2)}, recurrence {d.recurrence_count ?? "-"}
                </span>
              )}
              {d.trace_url && (
                <a href={d.trace_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-foreground">
                  Trace
                  <ExternalLinkIcon className="size-3" aria-hidden />
                </a>
              )}
              <a href={`#/retrieval/${id}`} className="flex items-center gap-1 hover:text-foreground">
                <SearchCheckIcon className="size-3.5" aria-hidden />
                Retrieval
              </a>
              <SyntheticStamp />
            </>
          ) : (
            <Skeleton className="h-5 w-80" />
          )
        }
        actions={<StreamIndicator state={stream.state} />}
      />

      <div className="mx-5 grid flex-1 gap-4 lg:mx-8 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="panel flex min-h-[560px] min-w-0 flex-col overflow-hidden">
          {run?.failed && (
            <Alert variant="destructive" className="m-4 mb-0 w-auto">
              <OctagonXIcon />
              <AlertTitle>The run failed</AlertTitle>
              <AlertDescription>{run.failed}</AlertDescription>
            </Alert>
          )}
          {graph.isError ? (
            <div className="p-6">
              <ErrorNote error={graph.error} />
            </div>
          ) : graph.data && run ? (
            <FlowGraph
              shape={graph.data}
              run={run}
              selected={selected}
              onSelect={(nodeId) => {
                setSelected(nodeId)
                if (nodeId) setPanel("node")
              }}
              className="min-h-[520px] flex-1"
            />
          ) : (
            <Skeleton className="m-6 flex-1" />
          )}
          <Scrubber steps={stream.steps} cursor={cursor} onCursor={setCursor} live={stream.state === "live"} />
        </div>

        <aside className="panel flex min-w-0 flex-col overflow-hidden">
          <Tabs value={panel} onValueChange={(v) => setPanel(v as Panel)} className="flex-1 gap-0">
            <div className="border-b border-border px-4 py-3">
              <TabsList>
                <TabsTrigger value="node">Node</TabsTrigger>
                {d?.image && (
                  <TabsTrigger value="image" className={cn(status === "awaiting_label" && "text-st-wait")}>
                    Image
                  </TabsTrigger>
                )}
                <TabsTrigger value="findings">
                  Findings{d?.findings.length ? <span className="tabular text-muted-foreground">{d.findings.length}</span> : null}
                </TabsTrigger>
                <TabsTrigger value="agents">Agents</TabsTrigger>
                <TabsTrigger value="review" className={cn(status === "awaiting_approval" && !d?.fork_of && "text-st-wait")}>
                  Review
                </TabsTrigger>
                <TabsTrigger value="time">Time travel</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="node" className="p-4">
              {run && <NodePanel run={run} selected={selected} steps={stream.steps} upto={upto} />}
            </TabsContent>
            <TabsContent value="image" className="p-4">
              {d ? (
                <ImagePanel
                  detail={d}
                  onLabelled={async () => {
                    // The label endpoint waits for the resumed run, like a decision.
                    await stream.catchUp()
                    setCursor(null)
                    refresh()
                  }}
                />
              ) : (
                <Skeleton className="h-60" />
              )}
            </TabsContent>
            <TabsContent value="findings" className="p-4">
              {d ? <FindingsPanel detail={d} /> : <Skeleton className="h-60" />}
            </TabsContent>
            <TabsContent value="agents" className="p-4">
              <AgentPanel id={id} refreshKey={`${d?.updated_at}-${stream.steps.length}`} />
            </TabsContent>
            <TabsContent value="time" className="p-4">
              {d ? <WriteControls><TimeTravelPanel detail={d} running={stream.state === "live"} /></WriteControls> : <Skeleton className="h-60" />}
            </TabsContent>
            <TabsContent value="review" className="p-4">
              {d ? (
                <WriteControls><DecisionPanel
                  detail={d}
                  onDecided={async () => {
                    // The decision endpoint waits for the short resumed run, so its
                    // steps are already stored: fetch them, then refresh the detail.
                    await stream.catchUp()
                    setCursor(null)
                    setPanel("review")
                    refresh()
                  }}
                /></WriteControls>
              ) : (
                <Skeleton className="h-60" />
              )}
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>
  )
}

function StreamIndicator({ state }: { state: StreamState }) {
  const text = { connecting: "Connecting", live: "Live", idle: "Run idle", error: "Stream lost" }[state]
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1.5 text-xs",
        state === "live" ? "text-st-run" : state === "error" ? "text-st-fail" : "text-muted-foreground",
      )}
      aria-live="polite"
    >
      <span className={cn("size-1.5 rounded-full bg-current", state === "live" && "motion-safe:animate-pulse")} aria-hidden />
      {text}
    </span>
  )
}
