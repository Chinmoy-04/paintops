import { useQuery } from "@tanstack/react-query"
import { ActivityIcon, ExternalLinkIcon, InfoIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Columns } from "@/components/charts/Columns"
import { ticks } from "@/components/charts/scale"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { StatusBadge } from "@/components/status"
import { Term } from "@/components/Term"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { ago, shortId } from "@/lib/format"
import { boothName, defectName } from "@/lib/plant"
import { href } from "@/lib/router"
import type { Observability as Data } from "@/lib/types"
import { cn } from "@/lib/utils"

const secs = (v: number | null | undefined) => (v == null ? "-" : v < 10 ? `${v.toFixed(2)} s` : `${v.toFixed(1)} s`)
const count = (v: number) => v.toLocaleString()
const title = (r: Data["investigations"][number]) => (r.defect_type ? `${defectName(r.defect_type)} in ${boothName(r.booth_id)}` : shortId(r.investigation_id))

function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cn("inline-flex items-center gap-1 underline-offset-4 hover:underline", className)}>
      {children}
      <ExternalLinkIcon className="size-3" aria-hidden />
    </a>
  )
}

/** The two times on one line: how long a usual run takes, and a slow one. */
function Times({ d }: { d: Data }) {
  const { p50_s: mid, p95_s: slow, mean_s: mean, start_runs: n } = d.latency
  if (mid == null || slow == null) return null
  const top = ticks(slow).at(-1)!
  const at = (v: number) => `${(v / top) * 100}%`
  return (
    <section className="panel flex min-w-0 flex-col gap-5 p-5" aria-label="Time for a first run">
      <h2 className="text-lg font-semibold">From report to conclusion</h2>
      <p className="max-w-[34ch] text-2xl leading-snug font-semibold text-balance">Half of the runs took less than {secs(mid)}.</p>
      <div className="flex flex-col gap-2">
        <div className="relative mt-7 h-3 rounded-full bg-muted" aria-hidden>
          <span className="time-fill absolute inset-y-0 left-0 rounded-full bg-paint/35" style={{ width: at(slow) }} />
          <span className="time-fill absolute inset-y-0 left-0 rounded-full bg-paint" style={{ width: at(mid) }} />
          <span className="absolute bottom-5 -translate-x-1/2 text-sm" style={{ left: at(mid) }}>p50</span>
          <span className="absolute bottom-5 -translate-x-1/2 text-sm" style={{ left: at(slow) }}>p95</span>
        </div>
        <div className="flex justify-between text-sm text-muted-foreground" aria-hidden><span>0 s</span><span>{top} s</span></div>
      </div>
      <dl className="grid grid-cols-3 gap-4 text-sm">
        <div><dt className="text-muted-foreground"><Term id="p50">p50</Term></dt><dd className="text-base font-semibold">{secs(mid)}</dd></div>
        <div><dt className="text-muted-foreground"><Term id="p95">p95</Term></dt><dd className="text-base font-semibold">{secs(slow)}</dd></div>
        <div><dt className="text-muted-foreground">Average</dt><dd className="text-base font-semibold">{secs(mean)}</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">Measured over {n} first runs, before a person decides.</p>
    </section>
  )
}

/** What the language model was asked for, in numbers. */
function Use({ d }: { d: Data }) {
  const tokens = d.model.prompt_tokens + d.model.completion_tokens
  const scripted = d.model.name === "demo_scripted"
  const rows: [ReactNode, string, string][] = [
    [<Term id="model_call">Model calls</Term>, count(d.model.calls), scripted ? "answered by the script" : d.model.name],
    [<Term id="token">Tokens</Term>, count(tokens), scripted && !tokens ? "none in demo mode" : `${count(d.model.prompt_tokens)} in, ${count(d.model.completion_tokens)} out`],
    ["Estimated cost", `$${d.cost.estimated.toFixed(2)}`, d.cost.per_1k_tokens ? `$${d.cost.per_1k_tokens} per 1,000 tokens` : "local model, priced at $0"],
    ["Running now", count(d.runs_in_progress), ""],
  ]
  return (
    <section className="panel flex min-w-0 flex-col p-5" aria-label="Model use">
      <h2 className="pb-3 text-lg font-semibold">What the model did</h2>
      <dl className="flex flex-1 flex-col justify-between divide-y divide-border">
        {rows.map(([label, value, note], i) => (
          <div key={i} className="grid flex-1 grid-cols-[1fr_auto] content-center items-baseline gap-x-4 py-2.5">
            <dt>{label}</dt>
            <dd className={cn("text-xl font-semibold", i === 3 && d.runs_in_progress > 0 && "text-st-run")}>{value}</dd>
            {note && <dd className="col-span-2 text-sm text-muted-foreground">{note}</dd>}
          </div>
        ))}
      </dl>
    </section>
  )
}

/** The last investigations, oldest first. All charts share the same runs and the same pointer. */
function Charts({ rows }: { rows: Data["investigations"] }) {
  const [active, setActive] = useState<string | null>(null)
  const runs = [...rows].reverse()
  const columns = (value: (r: Data["investigations"][number]) => number) =>
    runs.map((r) => ({ key: r.investigation_id, value: value(r), label: title(r), note: ago(r.last_run_at), href: href({ name: "investigation", id: r.investigation_id }) }))
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Columns title="Run time" unit="seconds for each investigation, all its runs added" columns={columns((r) => r.duration_s)} format={secs} active={active} onActive={setActive} />
      <Columns title="Model calls" unit="for each investigation" columns={columns((r) => r.model_calls)} format={count} active={active} onActive={setActive} />
      {rows.some((r) => r.tokens > 0) && <Columns title="Tokens" unit="for each investigation" columns={columns((r) => r.tokens)} format={count} active={active} onActive={setActive} className="xl:col-span-2" />}
    </div>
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
          <p className="max-w-[62ch] text-base">
            How long the agents take and how much they ask the model, over {d ? `the last ${d.runs_measured} runs` : "the last runs"}.
          </p>
        }
        actions={
          d && (
            <div className="flex items-center gap-4 rounded-full bg-background/90 px-4 py-2 text-sm">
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
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Times d={d} />
              <Use d={d} />
            </div>
            {d.investigations.length > 1 && <Charts rows={d.investigations} />}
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
                <Empty className="panel py-10">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ActivityIcon />
                    </EmptyMedia>
                    <EmptyTitle>No measured runs yet</EmptyTitle>
                    <EmptyDescription>Run a scenario from the control room and its timings and trace appear here.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="panel overflow-x-auto">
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
                              <span>{title(r)}</span>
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
