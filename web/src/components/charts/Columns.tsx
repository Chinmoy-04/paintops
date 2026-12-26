import { useId, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { ticks } from "./scale"

export type Column = { key: string; value: number; label: string; note: string; href?: string }

/**
 * One measure over the last runs, oldest on the left. The way it moves is ported from the SubspaceAD charts: it fills once, the
 * column under the pointer stays and the others step back. `active` is shared, so charts with the same runs move together.
 */
export function Columns({ title, unit, columns, format, active, onActive, className }: { title: ReactNode; unit: string; columns: Column[]; format: (v: number) => string; active: string | null; onActive: (key: string | null) => void; className?: string }) {
  const marks = ticks(Math.max(...columns.map((c) => c.value), 0))
  const top = marks.at(-1)!
  const id = useId()
  const [seen] = useState(() => new Set(columns.map((c) => c.key))) // columns that arrive later grow without waiting their turn
  const now = columns.find((c) => c.key === active)
  const peak = columns.reduce((a, b) => (b.value > a.value ? b : a), columns[0])
  return (
    <figure aria-labelledby={id} className={cn("panel flex min-w-0 flex-col gap-4 p-5", className)}>
      <figcaption id={id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-lg font-semibold">{title}</span>
        <span className="min-h-5 text-sm text-muted-foreground" aria-hidden>
          {now ? <><strong className="font-semibold text-foreground">{format(now.value)}</strong> {now.label}, {now.note}</> : unit}
        </span>
      </figcaption>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
        <div className="relative h-52 w-9 text-right text-sm text-muted-foreground" aria-hidden>
          {marks.map((m) => <span key={m} className="tabular absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(m / top) * 100}%` }}>{m}</span>)}
        </div>
        <div className="relative h-52">
          {marks.map((m) => <span key={m} aria-hidden className={cn("absolute inset-x-0 h-px", m ? "bg-border" : "bg-foreground/40")} style={{ bottom: `${(m / top) * 100}%` }} />)}
          <ul className="absolute inset-0 flex items-stretch" onPointerLeave={() => onActive(null)}>
            {columns.map((c, i) => (
              <li key={c.key} className="min-w-0 flex-1">
                <a
                  href={c.href}
                  aria-label={`${c.label}, ${c.note}: ${format(c.value)}`}
                  onPointerEnter={() => onActive(c.key)}
                  onFocus={() => onActive(c.key)}
                  onBlur={() => onActive(null)}
                  className="group relative flex h-full items-end justify-center px-[12%] outline-none"
                >
                  <span
                    className={cn("chart-rise relative block w-full max-w-6 rounded-t-[4px] bg-paint transition-opacity duration-200 group-focus-visible:ring-3 group-focus-visible:ring-ring", active && active !== c.key && "opacity-30")}
                    style={{ height: `${Math.max(0.6, (c.value / top) * 100)}%`, animationDelay: seen.has(c.key) ? `${i * 40}ms` : undefined }}
                  />
                  {c.key === peak.key && !active && <span className="tabular absolute text-sm font-medium whitespace-nowrap" style={{ bottom: `calc(${(c.value / top) * 100}% + 4px)` }}>{format(c.value)}</span>}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <span />
        <div className="flex justify-between pt-2 text-sm text-muted-foreground" aria-hidden><span>oldest</span><span>newest</span></div>
      </div>
    </figure>
  )
}
