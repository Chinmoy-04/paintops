import { useQueries } from "@tanstack/react-query"
import { ArrowLeftIcon } from "lucide-react"
import { modelLabel } from "@/components/models/ModelSwitch"
import { ErrorNote, PageHeader } from "@/components/page"
import { SeverityBadge, StatusBadge, SyntheticStamp } from "@/components/status"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { clean, words } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import type { AgentState, Finding, InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

type Side = { detail: InvestigationDetail; agent: AgentState }

/** Phase 10: an investigation and one of its forks, side by side. Differences are marked. */
export function Compare({ left, right }: { left: string; right: string }) {
  const results = useQueries({
    queries: [left, right].flatMap((id) => [
      { queryKey: ["investigation", id], queryFn: () => api.investigation(id), refetchInterval: 3_000 },
      { queryKey: ["agent", id, "compare"], queryFn: () => api.agent(id), refetchInterval: 3_000 },
    ]),
  })
  const error = results.find((r) => r.isError)?.error
  const sides: (Side | null)[] = [0, 2].map((i) =>
    results[i].data && results[i + 1].data ? { detail: results[i].data as InvestigationDetail, agent: results[i + 1].data as AgentState } : null,
  )
  const [a, b] = sides

  return (
    <div className="flex min-h-dvh flex-col">
      <PageHeader
        title="Compare runs"
        meta={
          <>
            <a href={`#/investigations/${left}`} className="flex items-center gap-1 hover:text-foreground">
              <ArrowLeftIcon className="size-3.5" aria-hidden />
              Original
            </a>
            <span>The fork re-ran from a checkpoint, with edited state or on another model. Rows that differ are marked.</span>
            <SyntheticStamp />
          </>
        }
      />
      {error ? (
        <div className="p-6">
          <ErrorNote error={error} />
        </div>
      ) : !a || !b ? (
        <Skeleton className="m-6 h-96" />
      ) : (
        <div className="panel mx-5 overflow-x-auto px-4 pb-2 lg:mx-8">
          <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="w-40 py-2 font-medium" />
                <th className="py-2 font-medium">
                  Original <a href={`#/investigations/${left}`} className="font-mono underline underline-offset-4">{left.slice(0, 8)}</a>
                </th>
                <th className="py-2 font-medium">
                  Fork <a href={`#/investigations/${right}`} className="font-mono underline underline-offset-4">{right.slice(0, 8)}</a>
                  {b.detail.fork_edits && <span className="ml-2 font-mono">{JSON.stringify(b.detail.fork_edits)}</span>}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows(a, b).map(([name, render, key]) => {
                const differs = key(a) !== key(b)
                return (
                  <tr key={name} className={cn("border-t border-border align-top", differs && "bg-st-wait/5")}>
                    <th scope="row" className="py-3 pr-3 text-left text-xs font-medium text-muted-foreground">
                      {name}
                      {differs && <span className="ml-1 text-st-wait">differs</span>}
                    </th>
                    <td className="py-3 pr-4">{render(a)}</td>
                    <td className="py-3">{render(b)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

type Row = [string, (s: Side) => React.ReactNode, (s: Side) => string]

const findings = (s: Side): Finding[] => s.agent.reviewed_findings ?? s.detail.findings
const runModel = (s: Side): string => s.agent.llm_model ?? findings(s).find((f) => f.specialist !== "equipment")?.provider ?? "-"

function rows(a: Side, b: Side): Row[] {
  const specialists = [...new Set([...findings(a), ...findings(b)].map((f) => f.specialist))].sort()
  const event = (s: Side) => s.agent.event ?? s.detail.event
  return [
    ["Status", (s) => <StatusBadge status={s.detail.status} />, (s) => s.detail.status],
    // Phase 12: the model of the run (the specialists' provider when the state has none).
    ["Model", (s) => <span className="text-xs">{modelLabel(runModel(s))}</span>, (s) => runModel(s)],
    [
      "Event",
      (s) => (
        <span className="tabular text-xs">
          {words(event(s)?.defect_type ?? "")}, confidence {event(s)?.model_confidence}, humidity {event(s)?.telemetry?.humidity_pct ?? "-"}
        </span>
      ),
      (s) => JSON.stringify([event(s)?.defect_type, event(s)?.model_confidence, event(s)?.telemetry?.humidity_pct]),
    ],
    ["Recurrence", (s) => <span className="tabular">{s.agent.recurrence_count ?? s.detail.recurrence_count}</span>, (s) => String(s.agent.recurrence_count)],
    [
      "Plan",
      (s) => <span className="text-xs">{(s.agent.specialists_planned ?? []).map((n) => nodeLabel(`${n}_agent`)).join(", ")}</span>,
      (s) => (s.agent.specialists_planned ?? []).join(),
    ],
    ...specialists.map(
      (name): Row => [
        nodeLabel(`${name}_agent`),
        (s) => {
          const f = findings(s).find((x) => x.specialist === name)
          if (!f) return <span className="text-xs text-muted-foreground">did not run</span>
          return (
            <div className="flex flex-col gap-1">
              <span className="tabular text-xs text-muted-foreground">
                {f.status === "failed" ? "failed" : `confidence ${f.confidence.toFixed(2)}`}
                {f.confidence_before_critic != null && ` (critic lowered from ${f.confidence_before_critic.toFixed(2)})`}
              </span>
              <span className="text-xs">{f.hypothesis}</span>
              <span className="text-xs text-muted-foreground">
                tools: {(f.tool_calls ?? []).map((t) => t.name).join(", ") || "none called"}
              </span>
            </div>
          )
        },
        (s) => {
          const f = findings(s).find((x) => x.specialist === name)
          return f ? `${f.status}${f.confidence}${f.hypothesis}${(f.tool_calls ?? []).map((t) => t.name).join()}` : ""
        },
      ],
    ),
    [
      "Critic",
      (s) => (
        <span className="text-xs">
          {s.agent.critique ? `${s.agent.critique.issues.length} issue(s), ${(s.agent.critique_round ?? 0) > 1 ? "sent back once" : "no send-back"}` : "-"}
        </span>
      ),
      (s) => JSON.stringify([s.agent.critique?.issues.length, s.agent.critique_round]),
    ],
    ["Severity", (s) => <SeverityBadge severity={s.agent.severity ?? s.detail.severity} />, (s) => String(s.agent.severity)],
    ["Route", (s) => <span className="text-xs">{words(s.agent.route ?? "-")}</span>, (s) => String(s.agent.route)],
    [
      "Ticket draft",
      (s) => <span className="text-xs">{s.detail.ticket_draft ? clean(s.detail.ticket_draft.title) : "none"}</span>,
      (s) => s.detail.ticket_draft?.title ?? "",
    ],
  ]
}
