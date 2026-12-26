import { useQuery } from "@tanstack/react-query"
import { ArrowRightIcon, CheckIcon } from "lucide-react"
import { ErrorNote, PageHeader } from "@/components/page"
import { reasonsOf, useCases } from "@/components/plant/Why"
import { SeverityBadge } from "@/components/status"
import { Term } from "@/components/Term"
import { buttonVariants } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { DEFECT_TERMS, isTerm } from "@/content/terms"
import { api, apiUrl } from "@/lib/api"
import { ago, words } from "@/lib/format"
import { boothName, byUrgency, defectName } from "@/lib/plant"
import type { InvestigationDetail, InvestigationSummary } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Everything that waits for a person: drafted tickets to decide, the most urgent first, and photos without a name. */
export function ReviewInbox() {
  const drafts = useQuery({ queryKey: ["investigations", "awaiting_approval"], queryFn: () => api.investigations("awaiting_approval"), refetchInterval: 10_000 })
  const photos = useQuery({ queryKey: ["investigations", "awaiting_label"], queryFn: () => api.investigations("awaiting_label"), refetchInterval: 10_000 })
  const rows = [...(drafts.data ?? [])].sort(byUrgency)
  const unnamed = [...(photos.data ?? [])].sort(byUrgency)
  const details = useCases([...rows, ...unnamed].map((r) => r.investigation_id))
  const error = drafts.error ?? photos.error
  const pending = drafts.isPending || photos.isPending
  return (
    <div className="flex flex-col">
      <PageHeader title="Review inbox" meta={<span>The agents only propose. Each ticket waits here until a person approves it, rejects it or asks for a revision.</span>} />
      <div className="flex flex-col gap-8 px-5 py-6 lg:px-8">
        {error ? (
          <ErrorNote error={error} />
        ) : pending ? (
          <Skeleton className="h-64" />
        ) : rows.length + unnamed.length === 0 ? (
          <Empty className="panel py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon"><CheckIcon /></EmptyMedia>
              <EmptyTitle>Nothing waits for you</EmptyTitle>
              <EmptyDescription>When a defect keeps coming back or is serious, the agents draft a ticket and stop. It then appears here.</EmptyDescription>
            </EmptyHeader>
            <a href="#/demo" className={buttonVariants({ variant: "outline", size: "lg" })}>Start a test case</a>
          </Empty>
        ) : (
          <>
            {rows.length > 0 && (
              <Group title={rows.length === 1 ? "1 ticket to decide" : `${rows.length} tickets to decide`} note={rows.length > 1 ? "The most serious first, then the longest waiting." : undefined}>
                {rows.map((r, i) => (
                  <Row key={r.investigation_id} r={r} detail={details.get(r.investigation_id)} first={i === 0} action="Review" />
                ))}
              </Group>
            )}
            {unnamed.length > 0 && (
              <Group title={unnamed.length === 1 ? "1 photo to name" : `${unnamed.length} photos to name`} note="The vision model was not sure which defect it saw.">
                {unnamed.map((r, i) => (
                  <Row key={r.investigation_id} r={r} detail={details.get(r.investigation_id)} first={!rows.length && i === 0} action="Name it" />
                ))}
              </Group>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 pt-4 pb-3.5">
        <h2 className="text-lg font-semibold">{title}</h2>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      <ul>{children}</ul>
    </section>
  )
}

function Row({ r, detail, first, action }: { r: InvestigationSummary; detail: InvestigationDetail | undefined; first: boolean; action: string }) {
  const photo = r.status === "awaiting_label"
  const defect = r.defect_type ?? ""
  const why = detail ? reasonsOf(detail).slice(0, 2).map((x) => x.says).join(" ") : null
  const guess = detail?.image?.predicted_type
  return (
    <li className="grid items-center gap-x-6 gap-y-3 border-t border-border px-5 py-4 lg:grid-cols-[minmax(0,1fr)_15rem_7.5rem]">
      <div className="flex min-w-0 items-start gap-4">
        {photo && detail?.image && <img src={apiUrl(detail.image.image_url)} alt="The panel in the photo" className="size-16 shrink-0 rounded-md object-cover" />}
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-semibold">
            <span>{photo ? "A photo without a name" : defect in DEFECT_TERMS && isTerm(defect) ? <Term id={defect} /> : defectName(defect)}, {boothName(r.booth_id)}</span>
            {r.severity && <SeverityBadge severity={r.severity} />}
          </h3>
          {detail ? (
            <p className="max-w-[70ch] text-pretty">{photo ? (guess ? `The model's best guess is ${words(guess)}.` : "The model has no guess.") : why || "No specialist found a clear signal."}</p>
          ) : (
            <Skeleton className="h-6 w-72 max-w-full" />
          )}
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-0.5 text-sm lg:flex-col">
        {r.recurrence_count !== null && (
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground"><Term id="recurrence">Seen</Term></dt>
            <dd className="tabular">{r.recurrence_count === 1 ? "once in an hour" : `${r.recurrence_count} times in an hour`}</dd>
          </div>
        )}
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Waiting since</dt>
          <dd className="tabular">{ago(r.created_at)}</dd>
        </div>
      </dl>
      <a href={`#/investigations/${r.investigation_id}`} className={cn(buttonVariants({ size: "lg", variant: first ? "default" : "outline" }), "justify-self-start lg:justify-self-end")}>
        {action}
        <span className="sr-only"> {defectName(defect)} at {boothName(r.booth_id)}</span>
        <ArrowRightIcon data-icon="inline-end" />
      </a>
    </li>
  )
}
