import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useNodesInitialized,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react"
import { useQuery } from "@tanstack/react-query"
import { NetworkIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { SyntheticStamp } from "@/components/status"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { words } from "@/lib/format"
import { href } from "@/lib/router"
import type { KgEntity, KgEntityDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

const KINDS = ["booth", "line", "equipment", "batch", "material", "defect", "document"]
const DEFECTS = ["orange_peel", "runs_sags", "dust_inclusion", "uneven_coverage", "fisheye_craters", "color_mismatch"]
const DEFAULT_ENTITY = "BOOTH-05"
const selectClass =
  "h-8 rounded-lg border border-input bg-input/30 px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

type EntityNodeType = Node<{ entity: KgEntity; centre: boolean }, "entity">
const hidden = "!size-1 !min-h-0 !min-w-0 !border-0 !bg-transparent"

/** An entity as a small zone; the one being explored carries the taped corners. */
function EntityNode({ data }: NodeProps<EntityNodeType>) {
  const e = data.entity
  return (
    <div
      className={cn(
        "flex w-44 flex-col gap-0.5 rounded-sm border bg-card px-2.5 py-1.5 shadow-[2px_2px_0_var(--background)]",
        data.centre ? "tape border-foreground [--tape-color:var(--foreground)]" : "border-border hover:border-muted-foreground",
      )}
    >
      <Handle type="target" position={Position.Top} className={hidden} />
      <span className="text-[0.65rem] tracking-wide text-muted-foreground uppercase">
        {e.kind === "document" ? String(e.doc_type ?? "document") : e.kind}
      </span>
      <span className="truncate font-mono text-xs" title={e.label}>
        {e.kind === "document" || e.kind === "defect" ? e.label : e.id}
      </span>
      <Handle type="source" position={Position.Bottom} className={hidden} />
    </div>
  )
}
const nodeTypes = { entity: EntityNode }

/** Frame the graph once every node has been measured (fitView on mount can run earlier). */
function FitWhenReady() {
  const ready = useNodesInitialized()
  const { fitView } = useReactFlow()
  useEffect(() => {
    if (ready) void fitView({ padding: 0.1 })
  }, [ready, fitView])
  return null
}

/** Rings by hop distance from the centre, each ring's nodes spread evenly. */
function radialLayout(detail: KgEntityDetail, centre: string): { nodes: EntityNodeType[]; edges: Edge[] } {
  const adj = new Map<string, string[]>()
  for (const e of detail.edges) {
    adj.set(e.source, [...(adj.get(e.source) ?? []), e.target])
    adj.set(e.target, [...(adj.get(e.target) ?? []), e.source])
  }
  const depth = new Map([[centre, 0]])
  const queue = [centre]
  while (queue.length) {
    const cur = queue.shift()!
    for (const n of adj.get(cur) ?? []) {
      if (depth.has(n)) continue
      depth.set(n, depth.get(cur)! + 1)
      queue.push(n)
    }
  }
  const rings = new Map<number, KgEntity[]>()
  for (const ent of detail.entities) {
    const d = depth.get(ent.id) ?? 1
    rings.set(d, [...(rings.get(d) ?? []), ent])
  }
  const nodes: EntityNodeType[] = []
  for (const [d, ents] of rings) {
    ents.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
    const radius = d * Math.max(170, ents.length * 24)
    ents.forEach((ent, i) => {
      const angle = (2 * Math.PI * i) / ents.length - Math.PI / 2
      nodes.push({
        id: ent.id,
        type: "entity",
        position: { x: Math.cos(angle) * radius - 88, y: Math.sin(angle) * radius - 20 },
        data: { entity: ent, centre: ent.id === centre },
        draggable: false,
      })
    })
  }
  const edges: Edge[] = detail.edges.map((e) => ({
    id: `${e.source}|${e.relation}|${e.target}`,
    source: e.source,
    target: e.target,
    type: "straight",
    label: words(e.relation),
    labelStyle: { fill: "var(--muted-foreground)", fontSize: 10 },
    labelBgStyle: { fill: "var(--background)" },
    style: { stroke: "var(--lane)", strokeWidth: 1.5 },
    markerEnd: { type: MarkerType.ArrowClosed, color: "var(--lane)", width: 14, height: 14 },
  }))
  return { nodes, edges }
}

/** Explore the plant knowledge graph: an entity, its neighbours, and the documents linked to it. */
export function KnowledgeGraph({ entity }: { entity?: string }) {
  const centre = entity ?? DEFAULT_ENTITY
  const [text, setText] = useState("")
  const [kind, setKind] = useState("booth")
  const [hops, setHops] = useState(1)
  const [defect, setDefect] = useState("")
  const list = useQuery({ queryKey: ["kg-entities", text, kind], queryFn: () => api.kgEntities(text, kind || undefined) })
  const detail = useQuery({ queryKey: ["kg-entity", centre, hops, defect], queryFn: () => api.kgEntity(centre, hops, defect || undefined) })
  const flow = useMemo(() => (detail.data ? radialLayout(detail.data, centre) : null), [detail.data, centre])

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Knowledge graph"
        meta={
          <>
            <span>Booths, lines, equipment, batches, materials, defects and documents, built from the plant tables and the SOP library.</span>
            <SyntheticStamp />
          </>
        }
      />
      <div className="grid gap-6 px-5 py-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:px-8 2xl:grid-cols-[240px_minmax(0,1fr)_380px]">
        <Section title="Entities">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search ids and names" aria-label="Search entities" />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Kind">
            {["", ...KINDS].map((k) => (
              <button
                key={k || "all"}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={cn("h-6 rounded-sm border px-1.5 text-xs", kind === k ? "border-foreground text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
              >
                {k || "all"}
              </button>
            ))}
          </div>
          {list.isError ? (
            <ErrorNote error={list.error} />
          ) : (
            <ul className="flex max-h-60 flex-col overflow-y-auto lg:max-h-[560px]">
              {list.data?.map((e) => (
                <li key={e.id}>
                  <a
                    href={href({ name: "graph", entity: e.id })}
                    aria-current={e.id === centre ? "true" : undefined}
                    className={cn("flex flex-col rounded-sm px-2 py-1 text-sm hover:bg-card", e.id === centre && "bg-accent")}
                  >
                    <span className="truncate font-mono text-xs">{e.id}</span>
                    <span className="truncate text-xs text-muted-foreground">{e.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title={centre}
          aside={
            <span className="flex items-center gap-2">
              Hops
              {[1, 2].map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={hops === h}
                  onClick={() => setHops(h)}
                  className={cn("h-6 w-6 rounded-sm border text-xs", hops === h ? "border-foreground text-foreground" : "border-border")}
                >
                  {h}
                </button>
              ))}
            </span>
          }
        >
          {detail.isError ? (
            <ErrorNote error={detail.error} />
          ) : !flow ? (
            <Skeleton className="h-[640px]" />
          ) : (
            <div className="h-[640px] rounded-sm border border-border">
              {/* Uncontrolled (default nodes), remounted per view, so React Flow measures the
                  nodes itself and fitView frames them. */}
              <ReactFlow
                key={`${centre}|${hops}`}
                defaultNodes={flow.nodes}
                defaultEdges={flow.edges}
                nodeTypes={nodeTypes}
                onNodeClick={(_, n) => {
                  if (n.id !== centre) window.location.hash = href({ name: "graph", entity: n.id })
                }}
                minZoom={0.2}
                nodesConnectable={false}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--lane)" />
                <Controls showInteractive={false} />
                <FitWhenReady />
              </ReactFlow>
            </div>
          )}
          <p className="text-xs text-muted-foreground">Click an entity to explore from it. Arrows point from source to target.</p>
        </Section>

        <Section title="Linked documents" aside="graph_lookup, up to 3 hops" className="lg:col-span-2 2xl:col-span-1">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            For defect
            <select className={selectClass} value={defect} onChange={(e) => setDefect(e.target.value)}>
              <option value="">Any</option>
              {DEFECTS.map((x) => (
                <option key={x} value={x}>
                  {words(x)}
                </option>
              ))}
            </select>
          </label>
          {detail.data && detail.data.related_documents.length === 0 && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <NetworkIcon className="size-4" aria-hidden />
              No document within 3 hops.
            </div>
          )}
          <ol className="flex flex-col gap-3">
            {detail.data?.related_documents.map((d) => (
              <li key={d.doc_id} className="flex flex-col gap-1.5 rounded-sm border border-border bg-card p-3">
                <div className="flex flex-wrap items-baseline gap-2 text-sm">
                  <a href={href({ name: "graph", entity: d.doc_id })} className="font-mono hover:underline">
                    {d.doc_id}
                  </a>
                  <span className="text-xs text-muted-foreground">
                    {d.doc_type}, {d.hops} hop{d.hops > 1 ? "s" : ""}
                  </span>
                  {d.matches_defect && (
                    <span className="ml-auto rounded-sm border border-st-ok/40 bg-st-ok/10 px-1.5 text-xs text-st-ok">about this defect</span>
                  )}
                </div>
                <p className="text-sm">{d.title}</p>
                <ol className="flex flex-col font-mono text-[0.7rem] text-muted-foreground">
                  {d.path.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                {d.quote && <blockquote className="border-l-2 border-border pl-2 text-xs whitespace-pre-line text-muted-foreground">{d.quote}</blockquote>}
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </div>
  )
}
