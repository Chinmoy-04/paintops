import { ArrowRightIcon, CheckIcon, EyeIcon, HandIcon, OctagonXIcon, XIcon, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Term } from "@/components/Term"
import { buttonVariants } from "@/components/ui/button"
import type { Case } from "@/lib/case"
import type { InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Draft, readable } from "./Decision"

/** The column beside the evidence while nobody has to decide: what comes next, or how it ended. */
export function Outcome({ c, detail, recorded }: { c: Case; detail: InvestigationDetail | undefined; recorded: boolean }) {
  const again = (primary: boolean) => (
    <a href="#/demo" className={cn(buttonVariants({ size: "lg", variant: primary ? "default" : "outline" }), "pointer-coarse:h-11")}>
      Try another scenario
    </a>
  )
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
        <div>{again(true)}</div>
        {c.draft && <Draft draft={c.draft} />}
      </Box>
    )
  if (c.moment === "closed")
    return (
      <Box icon={EyeIcon} tone="text-foreground" title={c.ending === "no_defect" ? "Nothing to do" : "Only watched, no ticket"}>
        <p className="text-sm text-muted-foreground">
          {c.ending === "no_defect" ? "The panel in the photo is good." : "No person is asked while a defect is rare and not serious. If it keeps coming back, the same rule asks for your decision."}
        </p>
        <div>{again(true)}</div>
      </Box>
    )
  if (c.moment === "failed")
    return (
      <Box icon={OctagonXIcon} tone="text-st-fail" title="The run did not finish">
        <p className="text-sm break-words text-muted-foreground">{c.error ?? "The report did not pass its check."}</p>
        <div>{again(true)}</div>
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
