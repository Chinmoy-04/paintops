import { Background, BackgroundVariant, Controls, ReactFlow, type NodeMouseHandler, type OnNodesChange } from "@xyflow/react"
import { useMemo, useState } from "react"
import { layoutGraph, type RunView } from "@/lib/graph"
import type { GraphShape } from "@/lib/types"
import { LaneEdge, type LaneEdgeType } from "./LaneEdge"
import { ZoneNode, type ZoneNodeType } from "./ZoneNode"

const nodeTypes = { zone: ZoneNode }
const edgeTypes = { lane: LaneEdge }

type Props = {
  shape: GraphShape
  run?: RunView
  selected?: string | null
  onSelect?: (id: string | null) => void
  notes?: Record<string, string>
  className?: string
}

/** The investigation graph on a pannable canvas, coloured by the run's state. */
export function FlowGraph({ shape, run, selected, onSelect, notes, className }: Props) {
  const positions = useMemo(() => layoutGraph(shape), [shape])
  // The nodes are rebuilt from the run on every render (controlled mode), so React Flow's
  // own measurements must be kept here; without them it keeps every node hidden.
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({})
  const onNodesChange: OnNodesChange<ZoneNodeType> = (changes) => {
    const sizes = changes.toArray().flatMap((c) => (c.type === "dimensions" && c.dimensions ? [[c.id, c.dimensions] as const] : []))
    if (sizes.length) setMeasured((prev) => ({ ...prev, ...Object.fromEntries(sizes) }))
  }

  const nodes: ZoneNodeType[] = shape.nodes.map((n) => {
    const view = run?.nodes.get(n.id)
    const pos = positions.get(n.id) ?? { x: 0, y: 0 }
    const terminal = n.id.startsWith("__")
    return {
      id: n.id,
      type: "zone",
      // Centre each node on its column (zones are 172 px wide, terminals 14 px).
      position: { x: pos.x - (terminal ? 7 : 86), y: pos.y },
      data: {
        id: n.id,
        state: view?.state ?? "idle",
        visits: view?.visits ?? 0,
        toolCalls: view?.toolCalls ?? 0,
        selected: selected === n.id,
        note: notes?.[n.id],
      },
      measured: measured[n.id],
      draggable: false,
      selectable: !terminal,
    }
  })

  const edges: LaneEdgeType[] = shape.edges
    .filter((e) => e.source !== e.target) // human_review's self-loop is a re-ask, not a lane
    .map((e) => {
      const key = `${e.source}>${e.target}`
      const loop = e.source === "human_review" && e.target === "draft_ticket"
      return {
        id: key,
        source: e.source,
        target: e.target,
        type: "lane",
        data: { walked: run?.walked.has(key) ?? false, active: run?.active.has(key) ?? false, conditional: e.conditional, loop },
      }
    })

  const onNodeClick: NodeMouseHandler = (_, node) => {
    if (!node.id.startsWith("__")) onSelect?.(node.id === selected ? null : node.id)
  }

  return (
    <div className={className}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={onNodeClick}
        onPaneClick={() => onSelect?.(null)}
        fitView
        fitViewOptions={{ padding: 0.12 }}
        minZoom={0.3}
        maxZoom={1.6}
        nodesConnectable={false}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="oklch(1 0 0 / 7%)" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  )
}
