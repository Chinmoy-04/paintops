import { AlertTriangleIcon, CheckIcon, HandIcon, LoaderIcon, OctagonXIcon, type LucideIcon } from "lucide-react"
import type { BoothState } from "@/lib/plant"
import { cn } from "@/lib/utils"

const LOOK: Record<BoothState, { icon: LucideIcon; tone: string }> = {
  running: { icon: LoaderIcon, tone: "text-st-run" },
  waiting: { icon: HandIcon, tone: "text-st-wait" },
  failed: { icon: OctagonXIcon, tone: "text-st-fail" },
  drift: { icon: AlertTriangleIcon, tone: "text-st-fail" },
  ok: { icon: CheckIcon, tone: "text-st-ok" },
}

/** The mark of a booth's state. A word always stands beside it. */
export function BoothSign({ state, className }: { state: BoothState; className?: string }) {
  const { icon: Icon, tone } = LOOK[state]
  return <Icon className={cn("size-4 shrink-0", tone, state === "running" && "motion-safe:animate-spin", className)} aria-hidden />
}
