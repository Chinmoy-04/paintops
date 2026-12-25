import { CheckIcon, HandIcon, MinusIcon } from "lucide-react"
import type { Stage, StageId } from "@/lib/case"
import { cn } from "@/lib/utils"

/** Where the case stands, in five steps. A finished step can be clicked: it shows the run as it was then. */
export function StageLine({ stages, waiting, onGo }: { stages: Stage[]; waiting: boolean; onGo: (id: StageId) => void }) {
  return (
    <ol aria-label="Progress" className="grid grid-cols-5 gap-1.5">
      {stages.map((s) => {
        const now = s.state === "now"
        const person = now && s.id === "decision" && waiting
        return (
          <li key={s.id} aria-current={now ? "step" : undefined} className="min-w-0">
            <button
              type="button"
              disabled={s.state !== "done"}
              onClick={() => onGo(s.id)}
              title={s.state === "done" ? `Show the run at "${s.label}"` : undefined}
              className={cn(
                "group flex min-h-11 w-full flex-col items-start gap-1.5 rounded-sm pt-1 text-left text-xs leading-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/60 sm:text-sm",
                now ? "font-semibold text-foreground" : s.state === "done" ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <span className="h-1.5 w-full overflow-hidden rounded-full bg-lane" aria-hidden>
                <span
                  className={cn(
                    "block h-full origin-left rounded-full transition-transform duration-500 ease-paint motion-reduce:transition-none",
                    s.state === "done" ? "scale-x-100 bg-foreground/75 group-hover:bg-foreground" : now ? (person ? "scale-x-100 bg-st-wait" : "stage-now scale-x-100 bg-st-run") : "scale-x-0",
                  )}
                />
              </span>
              <span className="flex items-start gap-1">
                {s.state === "done" && <CheckIcon className="mt-px hidden size-3.5 shrink-0 sm:block" aria-label="done:" />}
                {person && <HandIcon className="mt-px hidden size-3.5 shrink-0 text-st-wait sm:block" aria-hidden />}
                {s.state === "skipped" && <MinusIcon className="mt-px hidden size-3.5 shrink-0 sm:block" aria-hidden />}
                {s.label}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
