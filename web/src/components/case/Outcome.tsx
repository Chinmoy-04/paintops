import { ArrowRightIcon, CheckIcon, EyeIcon, HandIcon, OctagonXIcon, XIcon, type LucideIcon } from "lucide-react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useReadOnly } from "@/components/read-only"
import { Term } from "@/components/Term"
import { Button, buttonVariants } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { nextScenario } from "@/content/story"
import { api } from "@/lib/api"
import type { Case } from "@/lib/case"
import { navigate } from "@/lib/router"
import type { InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"
import { markStarted } from "@/world/store"
import { Draft, readable } from "./Decision"

/** The column beside the evidence while nobody has to decide: what comes next, or how it ended. */
export function Outcome({ c, detail, recorded }: { c: Case; detail: InvestigationDetail | undefined; recorded: boolean }) {
  const again = (primary: boolean) => <Onward source={(c.event ?? detail?.event)?.source} primary={primary} recorded={recorded} />
  if (c.moment === "approved")
    return (
      <Box icon={CheckIcon} tone="text-st-ok" title="One ticket was created">
        <p className="text-sm">
          <strong className="font-semibold">{c.draft && readable(c.draft.title)}</strong>
          <br />
          <span className="text-muted-foreground">
            Number <span className="font-mono text-xs text-foreground">{c.ticketId}</span>
          </span>
        </p>
        {c.comment && <p className="text-sm text-muted-foreground">Comment: "{c.comment}"</p>}
        <p className="text-sm text-muted-foreground">
          The car moves on in the picture only. PaintOps is not connected to a line: everything is <Term id="synthetic">synthetic</Term>.
        </p>
        <div className="flex flex-wrap gap-2">
          {!recorded && (
            <a href="#/tickets" className={cn(buttonVariants({ size: "lg" }), "pointer-coarse:h-11")}>
              Open the ticket
              <ArrowRightIcon data-icon="inline-end" />
            </a>
          )}
          {again(recorded)}
        </div>
        {c.draft && <Draft draft={c.draft} />}
      </Box>
    )
  if (c.moment === "rejected")
    return (
      <Box icon={XIcon} tone="text-st-fail" title="No ticket was created">
        <p className="text-sm text-muted-foreground">The draft was rejected. The reason is stored, so a similar case will get a second look.</p>
        {c.comment && <p className="text-sm">Comment: "{c.comment}"</p>}
        <div className="flex flex-wrap gap-2">{again(true)}</div>
        {c.draft && <Draft draft={c.draft} />}
      </Box>
    )
  if (c.moment === "closed")
    return (
      <Box icon={EyeIcon} tone="text-foreground" title={c.ending === "no_defect" ? "Nothing to do" : "Only watched, no ticket"}>
        <p className="text-sm text-muted-foreground">
          {c.ending === "no_defect" ? "The panel in the photo is good." : "No person is asked while a defect is rare and not serious. If it keeps coming back, the same rule asks for your decision."}
        </p>
        <div className="flex flex-wrap gap-2">{again(true)}</div>
      </Box>
    )
  if (c.moment === "failed")
    return (
      <Box icon={OctagonXIcon} tone="text-st-fail" title="The run did not finish">
        <p className="text-sm break-words text-muted-foreground">{c.error ?? "The report did not pass its check."}</p>
        <div className="flex flex-wrap gap-2">{again(true)}</div>
      </Box>
    )
  return (
    <Box icon={HandIcon} tone="text-muted-foreground" title="What happens next">
      <ol className="flex list-decimal flex-col gap-1.5 pl-4 text-sm marker:text-muted-foreground">
        <li>
          The <Term id="specialist">specialists</Term> look things up. You need to do nothing.
        </li>
        <li>
          The <Term id="critique">critic</Term> tests what they conclude.
        </li>
        <li>A fixed rule says if action is needed. If it is, the run stops and asks you.</li>
      </ol>
      {detail?.fork_of && <p className="text-sm text-muted-foreground">This run is a what-if copy, so it cannot be approved.</p>}
    </Box>
  )
}

/** The next scenario by name, started from here, and the way back to all of them. */
function Onward({ source, primary, recorded }: { source: string | null | undefined; primary: boolean; recorded: boolean }) {
  const qc = useQueryClient()
  const readOnly = useReadOnly()
  const next = nextScenario(source)
  const run = useMutation({
    mutationFn: (name: string) => api.runScenario(name),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["stats"] })
      markStarted(res.investigation_id)
      navigate({ name: "investigation", id: res.investigation_id })
    },
  })
  const look = (main: boolean) => cn(buttonVariants({ size: "lg", variant: main ? "default" : "outline" }), "pointer-coarse:h-11")
  if (!next)
    return (
      <a href="#/demo" className={look(primary)}>
        Try a scenario
      </a>
    )
  return (
    <>
      {recorded || readOnly ? (
        <a href={`#/recorded/${next.name}`} className={look(primary)}>
          Next: {next.title}
          <ArrowRightIcon data-icon="inline-end" />
        </a>
      ) : (
        <Button size="lg" variant={primary ? "default" : "outline"} className="pointer-coarse:h-11" disabled={run.isPending} onClick={() => run.mutate(next.name)}>
          Next: {next.title}
          {run.isPending ? <Spinner data-icon="inline-end" /> : <ArrowRightIcon data-icon="inline-end" />}
        </Button>
      )}
      <a href="#/demo" className={look(false)}>
        All scenarios
      </a>
      {run.isError && (
        <p role="alert" className="basis-full text-sm text-st-fail">
          It did not start. {run.error.message}
        </p>
      )}
    </>
  )
}

function Box({ icon: Icon, tone, title, children }: { icon: LucideIcon; tone: string; title: string; children: ReactNode }) {
  return (
    <section className="panel flex flex-col gap-3.5 p-5" aria-label={title}>
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Icon className={cn("size-5 shrink-0", tone)} aria-hidden />
        {title}
      </h2>
      {children}
    </section>
  )
}
