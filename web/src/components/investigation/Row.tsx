import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * One row of the Findings, Agents and What-if tabs: its name (and a short note) on the left, the rest on the right. Two sizes
 * only: what a row says is 1rem (`Says`), everything else 0.875rem. The same grid as the evidence panel (case/Evidence.tsx).
 */
export function Row({ name, note, children }: { name: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-x-5 gap-y-2 border-t border-border px-5 py-5 text-sm sm:grid-cols-[8.5rem_minmax(0,1fr)]">
      <div className="flex flex-wrap items-baseline gap-x-3 sm:flex-col sm:gap-y-1">
        <h3 className="text-base font-semibold">{name}</h3>
        {note && <p className="text-muted-foreground">{note}</p>}
      </div>
      <div className="flex max-w-[72ch] min-w-0 flex-col gap-2">{children}</div>
    </section>
  )
}

export function Says({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-base font-medium text-pretty", className)}>{children}</p>
}
