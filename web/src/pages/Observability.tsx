import { useQuery } from "@tanstack/react-query"
import { ActivityIcon, ExternalLinkIcon, InfoIcon } from "lucide-react"
import type { ReactNode } from "react"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { StatusBadge, SyntheticStamp } from "@/components/status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { ago, shortId, words } from "@/lib/format"
import type { Observability as Data } from "@/lib/types"
import { cn } from "@/lib/utils"

const secs = (v: number | null | undefined) => (v == null ? "-" : v < 10 ? `${v.toFixed(2)} s` : `${v.toFixed(1)} s`)
const count = (v: number) => v.toLocaleString()
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cn("inline-flex items-center gap-1 underline-offset-4 hover:underline", className)}>
      {children}
      <ExternalLinkIcon className="size-3" aria-hidden />
    </a>
  )
}

function Tiles({ d }: { d: Data }) {
  const tokens = d.model.prompt_tokens + d.model.completion_tokens
  const items = [
    { label: "Running now", value: count(d.runs_in_progress), hot: d.runs_in_progress > 0 },
    { label: "Run time p50", value: secs(d.latency.p50_s), note: `${d.latency.start_runs} first runs` },
    { label: "Run time p95", value: secs(d.latency.p95_s), note: `mean ${secs(d.latency.mean_s)}` },
    { label: "Model calls", value: count(d.model.calls), note: d.model.name },
    { label: "Tokens", value: count(tokens), note: `${count(d.model.prompt_tokens)} in, ${count(d.model.completion_tokens)} out` },
    {
      label: "Estimated cost",
      value: `$${d.cost.estimated.toFixed(2)}`,
      note: d.cost.per_1k_tokens ? `$${d.cost.per_1k_tokens} per 1k tokens` : "local model, priced at $0",
    },
  ]
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
      {items.map((it) => (
        <div key={it.label} className="flex flex-col gap-1 bg-background px-4 py-3">
          <dt className="text-xs text-muted-foreground">{it.label}</dt>
          <dd className={cn("tabular text-2xl font-semibold", it.hot && "text-st-run")}>{it.value}</dd>
          {it.note && <dd className="truncate text-xs text-muted-foreground">{it.note}</dd>}
        </div>
      ))}
    </dl>
  )
}

/** Latency, model use and the trace of every recent run, from GET /api/observability. */
export function Observability() {
  const q = useQuery({ queryKey: ["observability"], queryFn: api.observability, refetchInterval: 5_000 })
  const d = q.data
  return (
    <div className="flex flex-col">
      <PageHeader
        title="Observability"
        meta={
          <>
            <span>The last {d?.runs_measured ?? "…"} graph runs, updated every 5 s.</span>
            <SyntheticStamp />
          </>
        }
        actions={
          d && (
            <div className="flex items-center gap-4 text-sm">
              {d.links.langfuse && <ExternalLink href={d.links.langfuse}>Langfuse traces</ExternalLink>}
              {d.links.grafana && <ExternalLink href={d.links.grafana}>Grafana dashboards</ExternalLink>}
            </div>
          )
        }
      />
      <div className="flex flex-col gap-8 px-5 py-6 lg:px-8">
        {q.isError ? (
          <ErrorNote error={q.error} />
        ) : !d ? (
          <Skeleton className="h-24" />
        ) : (
          <>
            <Tiles d={d} />
            {!d.tracing && (
              <Alert>
                <InfoIcon />
                <AlertTitle>Tracing is off</AlertTitle>
                <AlertDescription>
                  Set LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY for the API (Docker Compose sets them) to send each investigation's trace to Langfuse.
                </AlertDescription>
              </Alert>
            )}
            <Section
              title="Recent investigations"
              aside={
                <span>
                  Logs: <code className="font-mono">docker compose logs api | grep &lt;investigation id&gt;</code>
                </span>
              }
            >
              {d.investigations.length === 0 ? (
                <Empty className="border border-dashed border-border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ActivityIcon />
                    </EmptyMedia>
                    <EmptyTitle>No measured runs yet</EmptyTitle>
                    <EmptyDescription>Run a scenario from the control room and its timings and trace appear here.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="overflow-x-auto rounded-sm border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Investigation</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Runs</TableHead>
                        <TableHead className="text-right">Run time</TableHead>
                        <TableHead className="text-right">Model calls</TableHead>
                        <TableHead className="text-right">Tokens</TableHead>
                        <TableHead>Last run</TableHead>
                        <TableHead>Trace</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.investigations.map((r) => (
                        <TableRow key={r.investigation_id}>
                          <TableCell>
                            <a href={`#/investigations/${r.investigation_id}`} className="flex flex-col hover:underline">
                              <span>{r.defect_type ? sentence(`${words(r.defect_type)} at ${r.booth_id}`) : r.investigation_id}</span>
                              <span className="font-mono text-xs text-muted-foreground">{r.investigation_id}</span>
                            </a>
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={r.status} />
                          </TableCell>
                          <TableCell className="tabular text-right">{r.runs}</TableCell>
                          <TableCell className="tabular text-right">{secs(r.duration_s)}</TableCell>
                          <TableCell className="tabular text-right">{count(r.model_calls)}</TableCell>
                          <TableCell className="tabular text-right">{count(r.tokens)}</TableCell>
                          <TableCell className="tabular text-muted-foreground">{ago(r.last_run_at)}</TableCell>
                          <TableCell>
                            {r.trace_url ? (
                              <ExternalLink href={r.trace_url} className="font-mono text-xs">
                                {shortId(r.trace_id)}
                              </ExternalLink>
                            ) : (
                              <span className="font-mono text-xs text-muted-foreground">{shortId(r.trace_id)}</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Section>
          </>
        )}
      </div>
    </div>
  )
}
