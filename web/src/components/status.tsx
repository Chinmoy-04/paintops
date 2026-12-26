import { CheckIcon, CircleDashedIcon, EyeIcon, HandIcon, LoaderIcon, OctagonXIcon, ScanSearchIcon, TagIcon, XIcon, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

type Tone = "wait" | "run" | "ok" | "fail" | "idle"

const STATUS: Record<string, { label: string; tone: Tone; icon: LucideIcon }> = {
  processing: { label: "Running", tone: "run", icon: LoaderIcon },
  awaiting_approval: { label: "Needs review", tone: "wait", icon: HandIcon },
  awaiting_label: { label: "Needs label", tone: "wait", icon: TagIcon },
  no_defect: { label: "No defect", tone: "ok", icon: ScanSearchIcon },
  approved: { label: "Approved", tone: "ok", icon: CheckIcon },
  rejected: { label: "Rejected", tone: "fail", icon: XIcon },
  monitored: { label: "Monitor only", tone: "idle", icon: EyeIcon },
  invalid: { label: "Invalid event", tone: "fail", icon: OctagonXIcon },
  failed: { label: "Failed", tone: "fail", icon: OctagonXIcon },
}

const TONE: Record<Tone, string> = {
  wait: "text-st-wait border-st-wait/40 bg-st-wait/12",
  run: "text-st-run border-st-run/40 bg-st-run/10",
  ok: "text-st-ok border-st-ok/40 bg-st-ok/10",
  fail: "text-st-fail border-st-fail/40 bg-st-fail/10",
  idle: "text-muted-foreground border-border bg-muted/40",
}

/** Status is never colour alone: every badge has an icon and a word. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const s = STATUS[status] ?? { label: status.replaceAll("_", " "), tone: "idle" as Tone, icon: CircleDashedIcon }
  const Icon = s.icon
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap",
        TONE[s.tone],
        className,
      )}
    >
      <Icon className={cn("size-3", status === "processing" && "motion-safe:animate-spin")} aria-hidden />
      {s.label}
    </span>
  )
}

/** A shape for each severity, so that it can be read without colour: more corners and more ink mean more serious. */
const MARK: Record<string, string> = { low: "M6 2.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7Z", medium: "M6 1.5L11 10.5H1Z", high: "M6 0.5L11.5 6L6 11.5L0.5 6Z", critical: "M3.7 0.5H8.3L11.5 3.7V8.3L8.3 11.5H3.7L0.5 8.3V3.7Z" }
export function SeverityMark({ severity, className }: { severity: string; className?: string }) {
  return (
    <svg viewBox="0 0 12 12" className={cn("size-2.5 shrink-0", className)} fill={severity === "low" ? "none" : "currentColor"} stroke="currentColor" strokeWidth={severity === "low" ? 1.5 : 0} aria-hidden>
      <path d={MARK[severity] ?? MARK.low} />
    </svg>
  )
}

const SEVERITY: Record<string, Tone> = { critical: "fail", high: "fail", medium: "wait", low: "idle" }

export function SeverityBadge({ severity }: { severity: string | null }) {
  if (!severity) return <span className="text-xs text-muted-foreground">-</span>
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 rounded-full border px-2 text-xs font-medium capitalize", TONE[SEVERITY[severity] ?? "idle"])}>
      <SeverityMark severity={severity} />
      {severity}
    </span>
  )
}

/** A small "SYNTHETIC" stamp: the product brief keeps it visible wherever data could pass for real. */
export function SyntheticStamp({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex h-5 items-center rounded-full border border-dashed border-foreground/45 bg-background/70 px-2 text-[0.7rem] font-semibold tracking-wide text-foreground", className)}>
      SYNTHETIC
    </span>
  )
}
