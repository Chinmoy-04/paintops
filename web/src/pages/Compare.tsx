import { useQueries } from "@tanstack/react-query"
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react"
import type { ReactNode } from "react"
import { modelLabel } from "@/components/models/ModelSwitch"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { SeverityBadge, StatusBadge } from "@/components/status"
import { Term } from "@/components/Term"
import { Skeleton } from "@/components/ui/skeleton"
import { isTerm } from "@/content/terms"
import { api } from "@/lib/api"
import { changesOf, eventOf, findings, recurrence, runModel, severityOf, verdict, type Side } from "@/lib/compare"
import { clean } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import { boothName, defectName, ticketTitle } from "@/lib/plant"
import type { AgentState, InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

/** An investigation and one of its what-if copies: what was changed, and what that changed. */
export function Compare({ left, right }: { left: string; right: string }) {
  const results = useQueries({
    queries: [left, right].flatMap((id) => [
      { queryKey: ["investigation", id], queryFn: () => api.investigation(id), refetchInterval: 3_000 },
      { queryKey: ["agent", id, "compare"], queryFn: () => api.agent(id), refetchInterval: 3_000 },
    ]),
  })
  const error = results.find((r) => r.isError)?.error
  const [a, b] = [0, 2].map((i): Side | null => (results[i].data && results[i + 1].data ? { detail: results[i].data as InvestigationDetail, agent: results[i + 1].data as AgentState } : null))
  const event = a && eventOf(a)

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Compare runs"
        meta={
          <>
            {event && <p className="w-full text-base">{defectName(event.defect_type)} in {boothName(event.booth_id)}: did the change lead to another result?</p>}
            <a href={`#/investigations/${left}`} className="flex min-h-8 items-center gap-1.5 text-sm underline pointer-coarse:min-h-11 decoration-foreground/30 underline-offset-4 hover:decoration-current">
              <ArrowLeftIcon className="size-4" aria-hidden />
              Back to the original
            </a>
          </>
        }
      />
      <div className="flex flex-col gap-8 px-5 pb-6 lg:px-8">{error ? <ErrorNote error={error} /> : !a || !b ? <Skeleton className="h-96" /> : <Result a={a} b={b} left={left} right={right} />}</div>
    </div>
  )
}

function Result({ a, b, left, right }: { a: Side; b: Side; left: string; right: string }) {
  const all = rows(a, b)
  const differ = all.filter((r) => r.key(a) !== r.key(b))
  const same = all.filter((r) => r.key(a) === r.key(b))
  const changes = changesOf(a, b.detail.fork_edits, runModel(a) && runModel(b) ? [modelLabel(runModel(a)), modelLabel(runModel(b))] : null)
  return (
    <>
      <section className="panel grid max-w-5xl gap-x-10 gap-y-5 p-5 md:grid-cols-2 md:p-6" aria-label="The result">
        <div className="flex flex-col gap-2.5">
          <h2 className="text-lg font-semibold">What was changed</h2>
          {changes.length ? (
            <dl className="flex flex-col gap-1.5">
              {changes.map((c) => (
                <div key={c.what} className="flex flex-wrap items-baseline gap-x-3">
                  <dt className="w-44 text-sm text-muted-foreground">{c.what}</dt>
                  <dd className="tabular flex items-center gap-2">
                    {c.from} <ArrowRightIcon className="size-4 text-muted-foreground" aria-label="to" /> <strong className="font-semibold text-paint">{c.to}</strong>
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>Nothing. The copy ran again from a <Term id="checkpoint">saved step</Term> with the same facts.</p>
          )}
        </div>
        <div className="flex flex-col gap-2.5">
          <h2 className="text-lg font-semibold">Did it matter?</h2>
          <p className="text-pretty" aria-live="polite">{verdict(a, b)}</p>
          <p className="text-sm text-muted-foreground">A copy is only for looking: it never creates a ticket.</p>
        </div>
      </section>
      <Section title={differ.length ? `${differ.length} ${differ.length === 1 ? "thing is" : "things are"} different` : "Nothing is different"}>
        {differ.length > 0 && <Rows rows={differ} a={a} b={b} left={left} right={right} marked />}
      </Section>
      {same.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">{same.length} {same.length === 1 ? "thing is" : "things are"} the same</summary>
          <div className="mt-3"><Rows rows={same} a={a} b={b} left={left} right={right} /></div>
        </details>
      )}
    </>
  )
}

/** The rows of both runs: a table with room for it, and one block for each row on a phone. */
function Rows({ rows, a, b, left, right, marked }: { rows: Row[]; a: Side; b: Side; left: string; right: string; marked?: boolean }) {
  const run = (name: string, id: string) => <a href={`#/investigations/${id}`} className="underline decoration-foreground/30 underline-offset-4 hover:decoration-current">{name} <span className="font-mono text-sm font-normal">{id.slice(0, 8)}</span></a>
  return (
    <table className="panel block w-full max-w-5xl md:table md:table-fixed">
      <thead className="max-md:sr-only">
        <tr className="text-left">
          <th scope="col" className="w-44 px-5 py-3"><span className="sr-only">What</span></th>
          <th scope="col" className="py-3 pr-5 font-semibold">{run("Original", left)}</th>
          <th scope="col" className="py-3 pr-5 font-semibold">{run("Copy", right)}</th>
        </tr>
      </thead>
      <tbody className="max-md:block">
        {rows.map((r) => (
          <tr key={r.name} className="border-t border-border align-top text-sm max-md:flex max-md:flex-col max-md:gap-2 max-md:px-4 max-md:py-3.5 max-md:first:border-t-0">
            <th scope="row" className="text-left font-medium max-md:text-base md:px-5 md:py-3.5">{r.term && isTerm(r.term) ? <Term id={r.term}>{r.name}</Term> : r.name}</th>
            {[a, b].map((s, i) => (
              <td key={i} className={cn("md:py-3.5 md:pr-5", marked && i === 0 && "text-muted-foreground")}>
                <span className="mb-0.5 block text-muted-foreground md:hidden">{i ? "Copy" : "Original"}</span>
                {r.show(s)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type Row = { name: string; term?: string; show: (s: Side) => ReactNode; key: (s: Side) => string }

function rows(a: Side, b: Side): Row[] {
  const specialists = [...new Set([...findings(a), ...findings(b)].map((f) => f.specialist))].sort()
  return [
    { name: "Status", show: (s) => <StatusBadge status={s.detail.status} />, key: (s) => s.detail.status },
    { name: "Severity", term: "severity", show: (s) => <SeverityBadge severity={severityOf(s)} />, key: (s) => String(severityOf(s)) },
    { name: "Route", term: "route_decision", show: (s) => (s.agent.route === "action_required" ? "Action needed" : s.agent.route === "monitor" ? "Watch only" : "Not reached"), key: (s) => String(s.agent.route) },
    { name: "Ticket draft", term: "draft_ticket", show: (s) => (s.detail.ticket_draft ? ticketTitle(clean(s.detail.ticket_draft.title)) : "None"), key: (s) => s.detail.ticket_draft?.title ?? "" },
    { name: "Recurrence", term: "recurrence", show: (s) => <span className="tabular">{recurrence(s) ?? "Unknown"}</span>, key: (s) => String(recurrence(s)) },
    {
      name: "Report",
      show: (s) => {
        const e = eventOf(s)
        return <span className="tabular">{defectName(e?.defect_type)}, confidence {e?.model_confidence ?? "unknown"}, humidity {e?.telemetry?.humidity_pct ?? "unknown"}{e?.telemetry?.humidity_pct !== undefined && " %"}</span>
      },
      key: (s) => JSON.stringify([eventOf(s)?.defect_type, eventOf(s)?.model_confidence, eventOf(s)?.telemetry?.humidity_pct]),
    },
    { name: "Plan", term: "plan_investigation", show: (s) => (s.agent.specialists_planned ?? []).map((n) => nodeLabel(`${n}_agent`)).join(", ") || "None", key: (s) => (s.agent.specialists_planned ?? []).join() },
    ...specialists.map((name): Row => {
      const of = (s: Side) => findings(s).find((x) => x.specialist === name)
      return {
        name: nodeLabel(`${name}_agent`),
        term: `${name}_agent`,
        show: (s) => {
          const f = of(s)
          if (!f) return "Did not run"
          return (
            <div className="flex flex-col gap-1">
              <span>{f.hypothesis}</span>
              <span className="tabular text-muted-foreground">
                {f.status === "failed" ? "Failed" : `Confidence ${f.confidence.toFixed(2)}`}
                {f.confidence_before_critic != null && `, lowered by the critic from ${f.confidence_before_critic.toFixed(2)}`}
              </span>
              <span className="font-mono text-xs break-words text-muted-foreground">{(f.tool_calls ?? []).map((t) => t.name).join(", ") || "no tools called"}</span>
            </div>
          )
        },
        key: (s) => {
          const f = of(s)
          return f ? `${f.status}${f.confidence}${f.hypothesis}${(f.tool_calls ?? []).map((t) => t.name).join()}` : ""
        },
      }
    }),
    {
      name: "Critic",
      term: "critique",
      show: (s) => {
        const n = s.agent.critique?.issues.length
        return n === undefined ? "Did not run" : `${n === 0 ? "No issues" : n === 1 ? "1 issue" : `${n} issues`}, ${(s.agent.critique_round ?? 0) > 1 ? "sent back once" : "nothing sent back"}`
      },
      key: (s) => JSON.stringify([s.agent.critique?.issues.length, s.agent.critique_round]),
    },
    { name: "Model", show: (s) => (runModel(s) ? modelLabel(runModel(s)) : "Unknown"), key: (s) => String(runModel(s)) },
  ]
}
