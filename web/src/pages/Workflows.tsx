import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { FlowGraph } from "@/components/graph/FlowGraph"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { NODE_INFO, isTerminal, nodeLabel } from "@/lib/graph"
import { cn } from "@/lib/utils"

/** The graph every investigation runs, and the subgraph inside each specialist. */
export function Workflows() {
  const graph = useQuery({ queryKey: ["graph"], queryFn: api.graph, staleTime: Infinity })
  const [selected, setSelected] = useState<string | null>(null)
  return (
    <div className="flex flex-col">
      <PageHeader title="Workflows" meta={<span>Read from GET /api/graph: the same nodes the investigation screen lights up.</span>} />
      {graph.isError ? (
        <div className="p-8">
          <ErrorNote error={graph.error} />
        </div>
      ) : !graph.data ? (
        <Skeleton className="m-8 h-[600px]" />
      ) : (
        <div className="flex flex-col gap-10 px-5 py-6 lg:px-8">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Section title="Investigation graph" aside="Dashed lanes are conditional; the policy picks one at run time.">
              <FlowGraph
                shape={graph.data}
                selected={selected}
                onSelect={setSelected}
                notes={Object.fromEntries(graph.data.nodes.map((n) => [n.id, n.id]))}
                className="h-[760px] rounded-sm border border-border" />
            </Section>
            <Section title="What each node does">
              <ul className="flex flex-col">
                {graph.data.nodes
                  .filter((n) => !isTerminal(n.id))
                  .map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => setSelected(selected === n.id ? null : n.id)}
                        className={cn(
                          "flex w-full flex-col gap-0.5 rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-card",
                          selected === n.id && "bg-accent",
                        )}
                      >
                        <span className="flex items-baseline justify-between gap-2 text-sm font-medium">
                          {nodeLabel(n.id)}
                          <span className="font-mono text-[0.7rem] font-normal text-muted-foreground">{n.id}</span>
                        </span>
                        <span className="text-xs text-muted-foreground">{NODE_INFO[n.id]?.job}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </Section>
          </div>
          <Section title="Inside each specialist" aside="A compiled subgraph with private state and at most 4 tool rounds.">
            <div className="grid gap-4 md:grid-cols-3">
              {Object.entries(graph.data.specialists).map(([name, shape]) => (
                <div key={name} className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">{nodeLabel(`${name}_agent`)}</h3>
                  <FlowGraph shape={shape} notes={Object.fromEntries(shape.nodes.map((n) => [n.id, n.id]))} className="h-[320px] rounded-sm border border-border" />
                </div>
              ))}
            </div>
          </Section>
        </div>
      )}
    </div>
  )
}
