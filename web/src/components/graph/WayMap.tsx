import { HandIcon } from "lucide-react"
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { nodeLabel } from "@/lib/graph"
import { drawn, edgesOf, lane, nodesOf, placeIn, ROWS, STAGES, steps, type WAYS } from "@/lib/paths"
import type { GraphShape } from "@/lib/types"
import { cn } from "@/lib/utils"

const PERSON = ["human_review", "label_image"]

/** The whole graph, with one way through it lit. The steps are buttons; the lines are drawn from their places. */
export function WayMap({ shape, way, selected, onSelect }: { shape: GraphShape; way: (typeof WAYS)[number]; selected: string | null; onSelect: (id: string | null) => void }) {
  const root = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 720, height: 780 })
  useLayoutEffect(() => {
    const el = root.current!
    const o = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    o.observe(el)
    return () => o.disconnect()
  }, [])

  const { width, height } = size
  const row = height / ROWS
  const small = width < 560
  const nodeW = small ? 76 : Math.min(166, width / 4.4)
  const nodeH = Math.min(38, row * 0.72)
  const box = (id: string) => {
    const [x, r] = placeIn(shape, id)
    const end = id.startsWith("__")
    const inset = small ? 4 : 14 // the outer lanes run beside the steps
    return { x: inset + ((width - 2 * inset) * x) / 100, y: (r + 1) * row, w: end ? 12 : nodeW, h: end ? 12 : nodeH }
  }
  const lit = edgesOf(way.way)
  const on = nodesOf(way.way)
  const order = (id: string) => Math.min(...[...lit].filter(([k]) => k.endsWith(`>${id}`)).map(([, i]) => i), 99)
  const edges = drawn(shape)

  return (
    <div ref={root} className="way-map relative h-[max(46rem,calc(100dvh-9rem))] max-h-[60rem]" role="group" aria-label={`The graph. Lit: ${way.label}`}>
      {STAGES.map((s) => (
        <div key={s.label} className="way-stage" style={{ top: (s.from + 1) * row, height: (s.to - s.from) * row }} aria-hidden>
          {!small && <span>{s.label}</span>}
        </div>
      ))}
      <svg className="absolute inset-0 size-full" aria-hidden>
        {edges.filter((e) => !lit.has(`${e.source}>${e.target}`)).map((e) => (
          <path key={`${e.source}>${e.target}`} d={lane(e.source, e.target, box, width)} className="way-lane" data-choice={e.conditional || undefined} />
        ))}
        <g key={way.id}>
          {edges.filter((e) => lit.has(`${e.source}>${e.target}`)).map((e) => {
            const d = lane(e.source, e.target, box, width)
            return (
              <g key={`${e.source}>${e.target}`} style={{ "--i": lit.get(`${e.source}>${e.target}`), "--n": way.way.length } as CSSProperties}>
                <path d={d} pathLength={1} className="way-lit" />
                <path d={d} pathLength={1} className="way-light" />
              </g>
            )
          })}
        </g>
        {["__start__", "__end__"].map((id) => <circle key={id} cx={box(id).x} cy={box(id).y} r={6} className="way-dot" />)}
      </svg>
      {steps(shape).map(({ id }) => {
        const b = box(id)
        const person = PERSON.includes(id)
        const Icon = person ? HandIcon : null
        return (
          <button
            key={id}
            type="button"
            aria-pressed={selected === id}
            onClick={() => onSelect(selected === id ? null : id)}
            data-on={on.has(id) || undefined}
            data-end={way.end === id || undefined}
            data-person={person || undefined}
            style={{ left: b.x, top: b.y, width: b.w, height: b.h, "--i": order(id) } as CSSProperties}
            className={cn("way-step", small && "px-0! text-xs!")}
          >
            {Icon && !small && <Icon className="size-4 shrink-0" aria-hidden />}
            <span className={cn(small ? "line-clamp-2 leading-tight" : "truncate")}>{nodeLabel(id)}</span>
          </button>
        )
      })}
    </div>
  )
}
