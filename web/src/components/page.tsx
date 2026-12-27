import type { ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AlertCircleIcon, RotateCcwIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function PageHeader({ title, meta, actions }: { title: string; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 px-5 pt-10 pb-5 md:pt-14 lg:px-8">
      <div className="flex min-w-0 flex-col gap-3">
        <h1 className="display text-[clamp(1.9rem,3.4vw,3.25rem)] text-paint">{title}</h1>
        {meta && <div className="flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 text-base text-foreground/85">{meta}</div>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-3", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside && <div className="text-xs text-muted-foreground">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** What could not be loaded and how to try again. With `title` it is about something the reader sent, which has its own button. */
export function ErrorNote({ error, title }: { error: unknown; title?: string }) {
  const qc = useQueryClient()
  return (
    <Alert variant="destructive" className="self-start">
      <AlertCircleIcon />
      <AlertTitle>{title ?? "Could not load this"}</AlertTitle>
      <AlertDescription className="text-foreground">{error instanceof Error ? error.message : String(error)}</AlertDescription>
      {!title && (
        <Button variant="outline" size="sm" className="col-start-2 mt-2 justify-self-start pointer-coarse:h-11" onClick={() => void qc.refetchQueries({ type: "active", predicate: (q) => q.state.status === "error" })}>
          <RotateCcwIcon data-icon="inline-start" />
          Try again
        </Button>
      )}
    </Alert>
  )
}
