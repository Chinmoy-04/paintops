import { useQuery } from "@tanstack/react-query"
import { InboxIcon } from "lucide-react"
import { ErrorNote, PageHeader } from "@/components/page"
import { SeverityBadge } from "@/components/status"
import { buttonVariants } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { ago, words } from "@/lib/format"
import { navigate } from "@/lib/router"

/** Every draft ticket waiting for a human, oldest first. */
export function ReviewInbox() {
  const list = useQuery({
    queryKey: ["investigations", "awaiting_approval"],
    queryFn: () => api.investigations("awaiting_approval"),
    refetchInterval: 10_000,
  })
  const rows = [...(list.data ?? [])].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))
  return (
    <div className="flex flex-col">
      <PageHeader title="Review inbox" meta={<span>Drafted tickets wait here until someone approves, revises or rejects them.</span>} />
      <div className="px-5 py-6 lg:px-8">
        {list.isError ? (
          <ErrorNote error={list.error} />
        ) : list.isPending ? (
          <Skeleton className="h-48" />
        ) : rows.length === 0 ? (
          <Empty className="border border-dashed border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <InboxIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing waits for review</EmptyTitle>
              <EmptyDescription>
                When the routing policy decides a defect needs action, the run drafts a ticket and pauses. It appears here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="overflow-hidden rounded-sm border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waiting since</TableHead>
                  <TableHead>Booth</TableHead>
                  <TableHead>Defect</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead className="text-right">Recurrence</TableHead>
                  <TableHead>
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.investigation_id} className="cursor-pointer" onClick={() => navigate({ name: "investigation", id: r.investigation_id })}>
                    <TableCell className="tabular">{ago(r.created_at)}</TableCell>
                    <TableCell className="font-mono">{r.booth_id}</TableCell>
                    <TableCell className="capitalize">{words(r.defect_type)}</TableCell>
                    <TableCell>
                      <SeverityBadge severity={r.severity} />
                    </TableCell>
                    <TableCell className="tabular text-right">{r.recurrence_count ?? "-"}</TableCell>
                    <TableCell className="text-right">
                      <a href={`#/investigations/${r.investigation_id}`} className={buttonVariants({ size: "sm" })} onClick={(e) => e.stopPropagation()}>
                        Review
                      </a>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  )
}
