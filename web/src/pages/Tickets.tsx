import { useQuery } from "@tanstack/react-query"
import { ArrowRightIcon, SearchIcon, TicketIcon } from "lucide-react"
import { useRef, useState } from "react"
import { ErrorNote, PageHeader } from "@/components/page"
import { Reasons, useCases } from "@/components/plant/Why"
import { SeverityBadge, SyntheticStamp } from "@/components/status"
import { Term } from "@/components/Term"
import { buttonVariants } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { ago, clean, shortId, words } from "@/lib/format"
import { ticketTitle } from "@/lib/plant"
import type { Ticket } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Tickets that exist because a person approved them: the list to scan, and the chosen one beside it. */
export function Tickets() {
  const list = useQuery({ queryKey: ["tickets"], queryFn: api.tickets, refetchInterval: 15_000 })
  const [chosen, setChosen] = useState<string | null>(null)
  const [find, setFind] = useState("")
  const sheet = useRef<HTMLElement>(null)
  const wanted = find.trim().toLowerCase()
  const rows = (list.data ?? []).filter((t) => !wanted || `${ticketTitle(t.title)} ${t.title} ${t.priority} ${t.approved_by ?? ""} ${t.ticket_id}`.toLowerCase().includes(wanted))
  const open = rows.find((t) => t.ticket_id === chosen) ?? rows[0]
  return (
    <div className="flex flex-col">
      <PageHeader title="Tickets" meta={<><span>Each one was approved by a person. No ticket is created without that.</span><SyntheticStamp /></>} />
      <div className="px-5 py-6 lg:px-8">
        {list.isError ? (
          <ErrorNote error={list.error} />
        ) : list.isPending ? (
          <Skeleton className="h-64" />
        ) : list.data.length === 0 ? (
          <Empty className="panel py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon"><TicketIcon /></EmptyMedia>
              <EmptyTitle>No tickets yet</EmptyTitle>
              <EmptyDescription>Approve a draft in the review inbox and its ticket appears here.</EmptyDescription>
            </EmptyHeader>
            <a href="#/review" className={buttonVariants({ variant: "outline", size: "lg" })}>Open the review inbox</a>
          </Empty>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
            <section aria-label="All tickets" className="panel overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3">
                <label className="relative flex-1">
                  <span className="sr-only">Find a ticket by defect, booth, priority or person</span>
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Defect, booth or person" className="pl-8" />
                </label>
                <span className="tabular text-sm text-muted-foreground" aria-live="polite">{rows.length} of {list.data.length}</span>
              </div>
              <ul className="lg:max-h-[34rem] lg:overflow-y-auto">
                {rows.map((t) => (
                  <li key={t.ticket_id} className="border-t border-border">
                    <button
                      type="button"
                      aria-current={t === open || undefined}
                      onClick={() => {
                        setChosen(t.ticket_id)
                        // on a phone the ticket stands below the list
                        if (window.innerWidth < 1024) requestAnimationFrame(() => sheet.current?.scrollIntoView({ block: "start", behavior: "smooth" }))
                      }}
                      className={cn("flex w-full flex-col gap-1.5 px-4 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset", t === open ? "bg-accent/60" : "hover:bg-accent/30")}
                    >
                      <span className="font-semibold text-pretty">{ticketTitle(t.title)}</span>
                      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
                        <SeverityBadge severity={t.priority} />
                        {ago(t.created_at)}, by {t.approved_by ?? "unknown"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {rows.length === 0 && <p className="border-t border-border px-4 py-6 text-sm">No ticket matches "{find}".</p>}
            </section>
            {open && <Sheet key={open.ticket_id} t={open} ref={sheet} />}
          </div>
        )}
      </div>
    </div>
  )
}

function Sheet({ t, ref }: { t: Ticket; ref: React.Ref<HTMLElement> }) {
  const detail = useCases([t.investigation_id]).get(t.investigation_id)
  const docs = [...new Map(t.sop_references.map((r) => [r.doc_id, r.title])).entries()]
  return (
    <article ref={ref} aria-labelledby="ticket" className="panel scroll-mt-4">
      <header className="flex flex-col gap-2 px-5 pt-4 pb-4">
        <h2 id="ticket" className="text-lg font-semibold text-pretty">{ticketTitle(t.title)}</h2>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
          <SeverityBadge severity={t.priority} />
          <span className="first-letter:uppercase">{words(t.ticket_type)}, {words(t.status)}</span>
          <span className="font-mono" title={t.ticket_id}>{shortId(t.ticket_id)}</span>
        </p>
      </header>
      <Part title="Why it was opened">
        <Reasons detail={detail} />
      </Part>
      <Part title="Who decided">
        <p>
          Approved by {t.approved_by ?? "an unknown reviewer"}, {ago(t.approved_at)}.
        </p>
        {detail?.review_comment && <p className="text-muted-foreground">"{detail.review_comment}"</p>}
      </Part>
      {docs.length > 0 && (
        <Part title={<>Procedures to follow (<Term id="sop" />)</>}>
          <ul className="flex flex-col gap-1.5 text-sm">
            {docs.map(([id, title]) => (
              <li key={id} className="grid gap-x-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <span className="font-mono">{id}</span>
                <span className="text-muted-foreground">{clean(title).replace(`${id} - `, "").replace(/ \(Synthetic.*\)$/, "")}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <details className="border-t border-border px-5 py-3.5 text-sm">
        <summary className="cursor-pointer font-medium">Full ticket text</summary>
        <pre className="pt-3 font-sans leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{clean(t.description)}</pre>
      </details>
      <div className="border-t border-border px-5 py-4">
        <a href={`#/investigations/${t.investigation_id}`} className={buttonVariants({ variant: "outline", size: "lg" })}>
          Open the investigation
          <ArrowRightIcon data-icon="inline-end" />
        </a>
      </div>
    </article>
  )
}

function Part({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-border px-5 py-4">
      <h3 className="text-sm text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}
