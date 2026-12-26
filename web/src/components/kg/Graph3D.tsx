import { CarFrontIcon, DropletIcon, FactoryIcon, FileTextIcon, FlaskConicalIcon, MinusIcon, PlusIcon, RotateCcwIcon, RouteIcon, ScanSearchIcon, WrenchIcon, type LucideIcon } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { Button } from "@/components/ui/button"
import { bestTurn, entityName, fit, kindName, layout3d, namesWithRoom, project, verb } from "@/lib/kg"
import type { KgEntityDetail } from "@/lib/types"
import { cn } from "@/lib/utils"
import { prefersReducedMotion } from "@/lib/webgl"

export const KIND_ICON: Record<string, LucideIcon> = { booth: CarFrontIcon, line: RouteIcon, equipment: WrenchIcon, batch: FlaskConicalIcon, material: DropletIcon, defect: ScanSearchIcon, document: FileTextIcon }
/** Seen from the side where there is room; on a phone from above, where the ring is round and its names have space. */
const tiltFor = (width: number) => (width < 560 ? 1.1 : 0.42)

/**
 * The graph as a model to turn: drag it, or use the arrow keys. The names are real buttons that follow their points, so they
 * stay sharp and work with a keyboard; everything here is also in the list view.
 */
export function Graph3D({ detail, centre, onOpen }: { detail: KgEntityDetail; centre: string; onOpen: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const points = useMemo(() => layout3d(detail, centre), [detail, centre])
  const view = useRef({ turn: 0, tilt: 0.42, zoom: 1 })
  const goal = useRef({ turn: 0, tilt: 0.42, zoom: 1 })
  const home = useRef(0)
  const frame = useRef(0)
  const [hot, setHot] = useState<string | null>(null)

  const draw = useCallback(() => {
    const el = box.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const { turn, tilt, zoom } = view.current
    const unit = fit(points, home.current, tiltFor(width), width, height) * zoom
    const at = new Map(points.map((p) => [p.entity.id, project(p.at, turn, tilt)]))
    const room = namesWithRoom(points.map(({ entity, hops }) => {
      const p = at.get(entity.id)!
      return { id: entity.id, x: p.x * unit, y: p.y * unit, near: p.near, hops, name: entityName(entity) }
    }), width < 560)
    for (const node of el.querySelectorAll<HTMLElement>("[data-node]")) {
      const p = at.get(node.dataset.node!)
      if (!p) continue
      node.toggleAttribute("data-mute", !room.has(node.dataset.node!))
      node.style.transform = `translate(${width / 2 + p.x * unit}px, ${height / 2 + p.y * unit}px) scale(${Math.min(1.12, Math.max(0.82, p.scale)).toFixed(3)})`
      node.style.zIndex = String(Math.round(100 + p.near * 20))
      node.style.setProperty("--far", String(Math.min(1, Math.max(0, -p.near / 2.4)).toFixed(3)))
    }
    for (const line of el.querySelectorAll<SVGLineElement>("[data-from]")) {
      const [a, b] = [at.get(line.dataset.from!), at.get(line.dataset.to!)]
      if (!a || !b) continue
      line.setAttribute("x1", String(width / 2 + a.x * unit))
      line.setAttribute("y1", String(height / 2 + a.y * unit))
      line.setAttribute("x2", String(width / 2 + b.x * unit))
      line.setAttribute("y2", String(height / 2 + b.y * unit))
      line.style.setProperty("--far", String(Math.min(1, Math.max(0, -(a.near + b.near) / 4)).toFixed(3)))
    }
    for (const ring of el.querySelectorAll<SVGPathElement>("[data-ring]")) {
      const r = Number(ring.dataset.ring)
      ring.setAttribute("d", Array.from({ length: 73 }, (_, i) => {
        const p = project({ x: Math.cos((i / 72) * Math.PI * 2) * r, y: 0, z: Math.sin((i / 72) * Math.PI * 2) * r }, turn, tilt)
        return `${i ? "L" : "M"}${(width / 2 + p.x * unit).toFixed(1)} ${(height / 2 + p.y * unit).toFixed(1)}`
      }).join(""))
    }
  }, [points])

  /** Glides to the wanted view and then rests: nothing is drawn while nobody turns it. */
  const go = useCallback(() => {
    cancelAnimationFrame(frame.current)
    const step = () => {
      const [v, g] = [view.current, goal.current]
      const k = prefersReducedMotion() ? 1 : 0.16
      let left = 0
      for (const key of ["turn", "tilt", "zoom"] as const) {
        const d = g[key] - v[key]
        v[key] += d * k
        left = Math.max(left, Math.abs(d))
      }
      draw()
      if (left > 0.0008) frame.current = requestAnimationFrame(step)
    }
    step()
  }, [draw])

  useEffect(() => {
    const el = box.current!
    const { width, height } = el.getBoundingClientRect()
    home.current = bestTurn(points, tiltFor(width), width, height)
    goal.current = { turn: home.current, tilt: tiltFor(width), zoom: 1 }
    view.current = { turn: home.current - 0.7, tilt: tiltFor(width), zoom: 0.86 }
    go()
    const size = new ResizeObserver(() => draw())
    size.observe(el)
    return () => {
      size.disconnect()
      cancelAnimationFrame(frame.current)
    }
  }, [points, draw, go])

  const turnBy = (turn: number, tilt: number, zoom = 1) => {
    const g = goal.current
    goal.current = { turn: g.turn + turn, tilt: Math.min(1.3, Math.max(-0.2, g.tilt + tilt)), zoom: Math.min(2.2, Math.max(0.6, g.zoom * zoom)) }
    go()
  }
  const drag = useRef<{ x: number; y: number } | null>(null)
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as Element).closest("button")) return
    drag.current = { x: e.clientX, y: e.clientY }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!drag.current) return
    turnBy((drag.current.x - e.clientX) * 0.008, e.pointerType === "touch" ? 0 : (e.clientY - drag.current.y) * 0.005)
    drag.current = { x: e.clientX, y: e.clientY }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const by = { ArrowLeft: [-0.3, 0], ArrowRight: [0.3, 0], ArrowUp: [0, 0.15], ArrowDown: [0, -0.15] }[e.key]
    if (!by) return
    e.preventDefault()
    turnBy(by[0], by[1])
  }

  const touches = new Set(hot ? detail.edges.flatMap((e) => (e.source === hot || e.target === hot ? [e.source, e.target] : [])) : [])
  return (
    <div
      ref={box}
      role="group"
      aria-label="Graph. Arrow keys turn it."
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      className="kg-stage relative h-[max(27rem,min(68svh,44rem))] cursor-grab touch-pan-y overflow-hidden rounded-lg outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:cursor-grabbing"
    >
      <svg className="absolute inset-0 size-full" aria-hidden>
        <path data-ring={1.25} className="kg-ring" />
        {points.some((p) => p.hops === 2) && <path data-ring={2.25} className="kg-ring" />}
        {detail.edges.map((e) => (
          <line key={`${e.source}|${e.relation}|${e.target}`} data-from={e.source} data-to={e.target} className="kg-edge" data-hot={hot ? e.source === hot || e.target === hot : e.source === centre || e.target === centre} />
        ))}
      </svg>
      {points.map(({ entity: e, hops }) => {
        const Icon = KIND_ICON[e.kind] ?? FactoryIcon
        const mid = hops === 0
        const link = mid ? undefined : detail.edges.find((x) => (x.source === centre && x.target === e.id) || (x.target === centre && x.source === e.id))
        return (
          <button
            key={e.id}
            type="button"
            data-node={e.id}
            data-mid={mid || undefined}
            data-dim={(hot && hot !== e.id && !touches.has(e.id)) || undefined}
            aria-current={mid ? "true" : undefined}
            onClick={() => !mid && onOpen(e.id)}
            onPointerEnter={() => setHot(e.id)}
            onPointerLeave={() => setHot(null)}
            onFocus={() => setHot(e.id)}
            onBlur={() => setHot(null)}
            className="kg-node group absolute top-0 left-0 size-0 outline-none"
          >
            <span className={cn("kg-orb absolute grid -translate-1/2 place-items-center rounded-full", mid ? "size-14" : hops === 1 ? "size-10" : "size-8")}>
              <Icon className={mid ? "size-6" : "size-4"} aria-hidden />
            </span>
            <span className={cn("kg-label absolute w-44 -translate-x-1/2 text-center text-sm leading-tight max-sm:w-28 max-sm:text-xs", mid ? "top-9" : hops === 1 ? "top-6.5" : "top-5")}>
              <span className={cn("kg-name line-clamp-2", mid && "text-base font-semibold")}>{entityName(e)}</span>
              <span className="kg-name text-muted-foreground">{hot === e.id && link ? verb(link.relation, link.target === e.id) : kindName(e)}</span>
            </span>
          </button>
        )
      })}
      <div className="absolute right-3 bottom-3 z-[300] flex gap-1.5">
        <Button variant="outline" size="icon-lg" aria-label="Smaller" onClick={() => turnBy(0, 0, 0.8)}><MinusIcon /></Button>
        <Button variant="outline" size="icon-lg" aria-label="Larger" onClick={() => turnBy(0, 0, 1.25)}><PlusIcon /></Button>
        <Button variant="outline" size="icon-lg" aria-label="Back to the first view" onClick={() => { goal.current = { turn: home.current, tilt: tiltFor(box.current!.clientWidth), zoom: 1 }; go() }}><RotateCcwIcon /></Button>
      </div>
    </div>
  )
}
