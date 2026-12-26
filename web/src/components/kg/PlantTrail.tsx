import { useEffect, useLayoutEffect, useRef, type PointerEvent } from "react"
import { along, onScreen, standsAt, times, type Stop } from "@/lib/trail"
import { boothName } from "@/lib/plant"
import type { Point } from "@/lib/kg"
import { cn } from "@/lib/utils"
import { boothPlace } from "@/world/stations"
import { setWorld, world } from "@/world/store"
import { KIND_ICON } from "./Graph3D"

export type Trail = { id: string; stops: Stop[]; /** The booth where the incident happened. */ end: string | null }
const BOOTHS = Array.from({ length: 9 }, (_, i) => `BOOTH-0${i + 1}`)
const CURVE = 28

/**
 * The trails over the real plant. The world calls `over` with its camera in every frame it draws, so names and lines keep to
 * their booths. Drag to turn the plant.
 */
export function PlantTrail({ start, trails, chosen, onStart, onChoose }: { start: string; trails: Trail[]; chosen: string | null; onStart: (booth: string) => void; onChoose: (id: string) => void }) {
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const eye = useRef<{ m: number[]; width: number; height: number } | null>(null)
  const now = trails.find((t) => t.id === chosen)
  const end = now?.end ?? null

  const draw = () => {
    const el = root.current
    const cam = eye.current
    if (!el || !cam) return
    const to = (p: Point) => onScreen(p, cam.m, cam.width, cam.height)
    // names stay in the picture, clear of the text beside it: a report moves in from the edge and its line bends along, a booth's name goes
    const { left, right } = stage.current!.getBoundingClientRect()
    const moved = new Map<string, number>()
    for (const node of el.querySelectorAll<HTMLElement>("[data-at]")) {
      const [x, y, z] = node.dataset.at!.split(",").map(Number)
      const p = to({ x, y, z })
      if (node.dataset.report !== undefined) {
        const inside = Math.min(right - 112, Math.max(left + 112, p.x))
        moved.set(node.dataset.at!, inside - p.x)
        p.x = inside
      } else if (node.dataset.name === "start") p.x = Math.min(right - 30, Math.max(left + 44, p.x))
      else if (node.dataset.name) node.style.visibility = p.x < left + 36 ? "hidden" : ""
      node.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`
    }
    for (const path of el.querySelectorAll<SVGPathElement>("[data-way]")) {
      const way = path.dataset.way!.split(",")
      const [ax, ay, az, bx, by, bz] = way.map(Number)
      const [atA, atB] = [moved.get(way.slice(0, 3).join()) ?? 0, moved.get(way.slice(3).join()) ?? 0]
      const d = Array.from({ length: CURVE + 1 }, (_, i) => {
        const p = to(along({ x: ax, y: ay, z: az }, { x: bx, y: by, z: bz }, i / CURVE))
        return `${(p.x + atA * (1 - i / CURVE) ** 2 + atB * (i / CURVE) ** 2).toFixed(1)} ${p.y.toFixed(1)}`
      })
      path.setAttribute("d", `M${d.join("L")}`)
    }
    el.dataset.on = ""
  }
  useLayoutEffect(draw)

  useEffect(() => {
    setWorld({
      over: (camera, width, height) => {
        eye.current = { m: times(camera.projectionMatrix.elements, camera.matrixWorldInverse.elements), width, height }
        draw()
      },
    })
    return () => setWorld({ over: null, trail: null, turn: 0 })
  }, [])
  // the picture stays where it is while the page scrolls over it: then the trail goes
  useEffect(() => {
    const onScroll = () => root.current?.toggleAttribute("data-covered", window.scrollY > 150)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])
  useEffect(() => setWorld({ trail: { from: start, to: end === start ? null : end } }), [start, end])

  const drag = useRef<number | null>(null)
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as Element).closest("button")) return
    drag.current = e.clientX
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent) => {
    if (drag.current === null) return
    turnBy((e.clientX - drag.current) * 0.003)
    drag.current = e.clientX
  }

  const busy = new Set([start, end, ...(now?.stops.map((s) => s.id) ?? [])])
  const at = (p: Point) => `${p.x},${p.y},${p.z}`
  return (
    <div className="contents">
      <div
        ref={stage}
        role="group"
        aria-label="The plant. Arrow keys turn it."
        tabIndex={0}
        onKeyDown={(e) => {
          const by = { ArrowLeft: 0.12, ArrowRight: -0.12 }[e.key]
          if (!by) return
          e.preventDefault()
          turnBy(by)
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        className="h-full min-h-[34rem] cursor-grab touch-pan-y rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/60 active:cursor-grabbing"
      />
      <div ref={root} className="trail-layer">
        <svg className="absolute inset-0 size-full" aria-hidden>
          {trails.map((t) => {
            const points = standsAt(t.stops, t.end, boothPlace)
            const ground = t.end ? boothPlace(t.end) : null
            const last = points.at(-1)!
            return (
              <g key={t.id} data-on={t.id === chosen || undefined} className="trail">
                {ground && <path data-way={`${at(last)},${ground.x},0,${ground.z}`} className="trail-drop" />}
                {points.slice(1).map((p, i) => (
                  <g key={i} style={{ "--i": i } as React.CSSProperties}>
                    <path data-way={`${at(points[i])},${at(p)}`} pathLength={1} className="trail-way" />
                    {t.id === chosen && <path data-way={`${at(points[i])},${at(p)}`} pathLength={1} className="trail-light" />}
                  </g>
                ))}
              </g>
            )
          })}
        </svg>
        {BOOTHS.map((id) => {
          const b = boothPlace(id)!
          return (
            <div key={id} data-name={id === start ? "start" : "booth"} data-at={`${b.x},4,${b.z}`} className="absolute top-0 left-0 size-0">
              <button type="button" aria-pressed={id === start} aria-label={`Start from ${boothName(id)}`} onClick={() => onStart(id)} data-busy={busy.has(id) || undefined} className={cn("trail-booth", id === start && "trail-start")}>
                {boothName(id)}
              </button>
            </div>
          )
        })}
        {now && standsAt(now.stops, now.end, boothPlace).map((p, i) => {
          const s = now.stops[i]
          if (s.kind === "booth" || s.kind === "document") return null
          const Icon = KIND_ICON[s.kind]
          return (
            <div key={s.id} data-at={at(p)} className="trail-stop absolute top-0 left-0 size-0" style={{ "--i": i } as React.CSSProperties}>
              <span className="trail-dot"><Icon className="size-4" aria-hidden /></span>
              <span className="trail-name"><span className="text-muted-foreground">{s.by}</span> {s.name}</span>
            </div>
          )
        })}
        {trails.map((t) => {
          const p = standsAt(t.stops, t.end, boothPlace).at(-1)!
          const Icon = KIND_ICON.document
          return (
            <div key={t.id} data-report data-at={at(p)} className="absolute top-0 left-0 size-0">
              <button type="button" aria-pressed={t.id === chosen} onClick={() => onChoose(t.id)} className="trail-report">
                <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{t.stops.at(-1)!.name}</span>
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Not all the way round: from behind, the walls hide the booths. */
function turnBy(by: number) {
  setWorld({ turn: Math.min(0.5, Math.max(-0.5, world.turn + by)) })
}
