import { useEffect, useRef } from "react"
import { boothName, COATS, levelsOf, lineName, shortState, type BoothState } from "@/lib/plant"
import type { Booth } from "@/lib/types"
import { cn } from "@/lib/utils"
import { setWorld, world } from "@/world/store"
import { BoothSign } from "./BoothSign"

export type FloorProps = { booths: Booth[]; states: Map<string, BoothState>; selected: string | null; onSelect: (id: string | null) => void }

/** The plant in the picture behind the page: one button on each booth. The world keeps them in place (World.tsx). */
export function PlantPicture({ booths, states, selected, onSelect }: FloorProps) {
  const root = useRef<HTMLUListElement>(null)
  const ids = booths.map((b) => b.booth_id).join()
  useEffect(() => {
    const el = root.current!
    world.booths = [...el.children] as HTMLElement[]
    // the picture stays where it is while the page scrolls over it: then the names go, and the plant rests
    const onScroll = () => {
      const covered = window.scrollY > 150
      el.toggleAttribute("data-covered", covered)
      if (world.shown === covered) setWorld({ shown: !covered })
    }
    setWorld({ shown: false })
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      world.booths = []
      setWorld({ shown: false })
    }
  }, [ids])
  return (
    <ul ref={root} className="booth-buttons" aria-label="Booths">
      {booths.map((b) => {
        const state = states.get(b.booth_id) ?? "ok"
        const on = selected === b.booth_id
        return (
          <li key={b.booth_id} data-booth={b.booth_id} className="booth-button absolute top-0 left-0">
            <button type="button" aria-pressed={on} onClick={() => onSelect(on ? null : b.booth_id)} className="group relative block size-full rounded-lg outline-none">
              <span
                className={cn(
                  "absolute top-(--door-y) left-(--door-x) flex -translate-1/2 items-center gap-1.5 rounded-full px-2.5 py-1 text-sm whitespace-nowrap shadow-md transition-colors duration-200 group-focus-visible:ring-3 group-focus-visible:ring-ring",
                  on ? "bg-foreground text-background" : "bg-card text-foreground group-hover:bg-accent",
                )}
              >
                {state !== "ok" && <BoothSign state={state} className={cn(on && "text-background")} />}
                <span className="font-semibold">{boothName(b.booth_id)}</span>
                <span className={cn(state === "ok" && "sr-only")}>{shortState(b, state)}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** The same nine booths as a plan: a row for each paint line, in the order a car passes them. */
export function PlantPlan({ booths, states, selected, onSelect }: FloorProps) {
  const lines = [...new Set(booths.map((b) => b.production_line))]
  return (
    <div className="flex flex-col gap-4">
      {lines.map((line) => (
        <section key={line} aria-label={lineName(line)} className="flex flex-col gap-1.5">
          <h3 className="text-sm font-semibold">{lineName(line)}</h3>
          <ul className="grid grid-cols-3 gap-2 sm:gap-3">
            {booths
              .filter((b) => b.production_line === line)
              .map((b) => {
                const state = states.get(b.booth_id) ?? "ok"
                const on = selected === b.booth_id
                const off = levelsOf(b.latest_telemetry).filter((l) => l.isOff)
                return (
                  <li key={b.booth_id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => onSelect(on ? null : b.booth_id)}
                      className={cn(
                        "panel flex h-full w-full flex-col gap-1 p-2.5 text-left text-sm transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/60 sm:min-h-28 sm:p-3.5",
                        on ? "flagged [--flag-color:var(--foreground)]" : state === "waiting" && "flagged",
                      )}
                    >
                      <span className="flex w-full flex-wrap items-baseline justify-between gap-x-2">
                        <span className="text-base font-semibold">{boothName(b.booth_id)}</span>
                        <span className="text-muted-foreground max-sm:hidden">{COATS[b.booth_type]?.label ?? b.booth_type}</span>
                      </span>
                      <span className="flex items-start gap-1.5">
                        <BoothSign state={state} className="mt-0.5" />
                        {shortState(b, state)}
                      </span>
                      {off.length > 0 && (
                        <span className="tabular mt-auto text-muted-foreground max-sm:hidden">
                          {off.map((l) => `${l.label} ${l.value.toFixed(l.digits)} ${l.unit}`).join(", ")}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
          </ul>
        </section>
      ))}
    </div>
  )
}
