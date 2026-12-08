import { useQuery } from "@tanstack/react-query"
import { ChevronRightIcon, TicketIcon } from "lucide-react"
import { Fragment, useState } from "react"
import { ErrorNote, PageHeader } from "@/components/page"
import { SeverityBadge, SyntheticStamp } from "@/components/status"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { ago, clean, words } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Tickets that exist because a human approved them. */
export function Tickets() {
  const list = useQuery({ queryKey: ["tickets"], queryFn: api.tickets, refetchInterval: 15_000 })
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="flex flex-col">
      <PageHeader
        title="Tickets"
        meta={
          <>
            <span>Created only after a reviewer approves the draft.</span>
            <SyntheticStamp />
          </>
        }
      />
      <div className="px-5 py-6 lg:px-8">
        {list.isError ? (
          <ErrorNote error={list.error} />
        ) : list.isPending ? (
          <Skeleton className="h-48" />
        ) : list.data.length === 0 ? (
          <Empty className="border border-dashed border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <TicketIcon />
              </EmptyMedia>
              <EmptyTitle>No tickets yet</EmptyTitle>
              <EmptyDescription>Approve a draft in the review inbox and its ticket appears here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="overflow-hidden rounded-sm border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">
                    <span className="sr-only">Details</span>
                  </TableHead>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Approved by</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.map((t) => {
                  const expanded = open === t.ticket_id
                  return (
                    <Fragment key={t.ticket_id}>
                      <TableRow className="cursor-pointer" onClick={() => setOpen(expanded ? null : t.ticket_id)} aria-expanded={expanded}>
                        <TableCell>
                          <ChevronRightIcon className={cn("size-4 text-muted-foreground transition-transform duration-150", expanded && "rotate-90")} aria-hidden />
                        </TableCell>
                        <TableCell className="font-mono text-xs">{t.ticket_id}</TableCell>
                        <TableCell className="max-w-[420px] truncate">{clean(t.title)}</TableCell>
                        <TableCell>
                          <SeverityBadge severity={t.priority} />
                        </TableCell>
                        <TableCell>{t.approved_by ?? "-"}</TableCell>
                        <TableCell className="tabular text-muted-foreground">{ago(t.created_at)}</TableCell>
                      </TableRow>
                      {expanded && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell />
                          <TableCell colSpan={5} className="whitespace-normal">
                            <div className="flex flex-col gap-2 py-2">
                              <pre className="font-sans text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{clean(t.description)}</pre>
                              <div className="flex flex-wrap items-center gap-3 text-xs">
                                <span className="text-muted-foreground">{words(t.ticket_type)}</span>
                                {t.sop_references.length > 0 && (
                                  <span className="font-mono">{[...new Set(t.sop_references.map((r) => r.doc_id))].join(", ")}</span>
                                )}
                                <a href={`#/investigations/${t.investigation_id}`} className="underline underline-offset-4">
                                  Open investigation
                                </a>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  )
}
