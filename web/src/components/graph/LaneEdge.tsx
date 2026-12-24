import { BaseEdge, getSmoothStepPath, type Edge, type EdgeProps } from "@xyflow/react"
import { useReducedMotion } from "motion/react"

export type LaneData = { walked: boolean; active: boolean; conditional: boolean; loop: boolean }
export type LaneEdgeType = Edge<LaneData, "lane">

/**
 * An edge drawn as a floor lane. Walked lanes are solid paint; the lane in use right
 * now marches its dashes and carries particles (paint droplets) toward the next node.
 */
export function LaneEdge(props: EdgeProps<LaneEdgeType>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props
  const reduce = useReducedMotion()
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 6,
    offset: data?.loop ? 36 : 16,
  })
  const active = Boolean(data?.active)
  const walked = Boolean(data?.walked)
  const stroke = active ? "var(--st-run)" : walked ? "oklch(from var(--st-ok) l c h / 70%)" : "var(--lane)"
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={active ? "lane-active" : undefined}
        style={{
          stroke,
          strokeWidth: active || walked ? 2 : 1.25,
          strokeDasharray: active ? "8 4" : data?.conditional && !walked ? "3 4" : undefined,
        }}
      />
      {active && !reduce &&
        [0, 0.45, 0.9].map((delay) => (
          <circle key={delay} r={3} fill="var(--st-run)">
            <animateMotion dur="1.35s" begin={`${delay}s`} repeatCount="indefinite" path={path} />
          </circle>
        ))}
    </>
  )
}
