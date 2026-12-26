import { useQuery } from "@tanstack/react-query"
import { ErrorNote } from "@/components/page"
import { Row, Says } from "@/components/investigation/Row"
import { Term } from "@/components/Term"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { words } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import { boothName } from "@/lib/plant"
import type { AgentState } from "@/lib/types"
import { cn } from "@/lib/utils"

const label = (name: string) => nodeLabel(`${name}_agent`)

/** `known`: a recorded run brings its own. Phase 10: what the agents remembered, how the supervisor planned, what the critic said. */
export function AgentPanel({ id, refreshKey, known }: { id: string; refreshKey: unknown; known?: AgentState }) {
  const agent = useQuery({ queryKey: ["agent", id, refreshKey], queryFn: () => api.agent(id), enabled: !known })
  const a = known ?? agent.data
  if (!known && agent.isError) return <div className="p-5"><ErrorNote error={agent.error} /></div>
  if (!a) return <Skeleton className="m-5 h-60" />
  return (
    <>
      <Memory a={a} />
      <Plan a={a} />
      <Critic a={a} />
    </>
  )
}

function Memory({ a }: { a: AgentState }) {
  const cases = a.memories?.similar_cases ?? []
  const issues = a.memories?.known_issues ?? []
  return (
    <Row name={<Term id="recall_memory">Memory</Term>}>
      <Says>
        {!a.memories ? "Not recalled yet." : cases.length + issues.length === 0 ? "No similar past case and no known issue at this booth." : cases.length ? `${cases.length} similar past case${cases.length === 1 ? "" : "s"}.` : "A known issue at this booth."}
      </Says>
      {cases.map((c) => (
        <div key={c.investigation_id} className="flex flex-col gap-0.5">
          <p>
            <a href={`#/investigations/${c.investigation_id}`} className="font-mono underline underline-offset-4">
              {c.investigation_id.slice(0, 8)}
            </a>{" "}
            {words(c.defect_type)} at {boothName(c.booth_id)}, <Outcome outcome={c.outcome} />
            <span className="tabular text-muted-foreground">, similarity {c.score.toFixed(2)}</span>
          </p>
          {c.suspected_cause && <p className="text-muted-foreground">{c.suspected_cause}</p>}
          {c.review_comment && <p className="text-muted-foreground">Reviewer: "{c.review_comment}"</p>}
          {c.revision_notes.length > 0 && <p className="text-muted-foreground">Revision notes: {c.revision_notes.join(" | ")}</p>}
        </div>
      ))}
      {issues.map((i) => (
        <p key={i.defect_type}>
          Known issue at {boothName(i.booth_id)}: {words(i.defect_type)}
          <span className="tabular text-muted-foreground">
            , approved {i.approved}, rejected {i.rejected}, monitored {i.monitored}
          </span>
        </p>
      ))}
    </Row>
  )
}

function Outcome({ outcome }: { outcome: string }) {
  return <span className={cn(outcome === "approved" ? "text-st-ok" : outcome === "rejected" ? "text-st-fail" : "text-muted-foreground")}>{outcome}</span>
}

function Plan({ a }: { a: AgentState }) {
  const p = a.plan
  return (
    <Row name={<Term id="plan_investigation">Plan</Term>}>
      <Says>{p ? `${[...p.base, ...p.added].map(label).join(", ")}.` : "Not planned yet."}</Says>
      {p && (
        <>
          {p.added.length > 0 && <p className="text-st-wait">Added to the fixed list: {p.added.map(label).join(", ")}</p>}
          {p.second_round.length > 0 && <p>Second round asked for: {p.second_round.map(label).join(", ")}</p>}
          {p.reasons.map((r) => (
            <p key={r} className="text-muted-foreground">
              Why: {r}
            </p>
          ))}
          <p className="text-muted-foreground">
            Decided by {p.source === "rules+model" ? "rules and the model" : "fixed rules"}
            {p.error && <span className="text-st-fail"> (model call failed: {p.error})</span>}
          </p>
        </>
      )}
    </Row>
  )
}

function Critic({ a }: { a: AgentState }) {
  const c = a.critique
  const sentBack = a.critique_round && a.critique_round > 1
  return (
    <Row name={<Term id="critique">Critic</Term>}>
      <Says className={cn(c && (sentBack || Object.keys(c.send_back).length > 0) && "text-st-wait")}>
        {!c
          ? "The critic has not run yet."
          : sentBack
            ? "Sent back once for another round, then passed on its second pass."
            : Object.keys(c.send_back).length
              ? `Sending back: ${Object.keys(c.send_back).map(label).join(", ")}.`
              : c.issues.length
                ? `Passed on its first pass, with ${c.issues.length} point${c.issues.length === 1 ? "" : "s"} noted.`
                : "Passed on its first pass, no issue found."}
      </Says>
      {c && (
        <>
          {c.issues.map((i, n) => (
            <p key={n} className="text-muted-foreground">
              <span className={i.kind === "missing_check" ? "text-st-wait" : i.kind === "unsupported_claim" ? "text-st-fail" : "text-foreground"}>{words(i.kind)}</span> ({label(i.specialist)}): {i.detail}
            </p>
          ))}
          {Object.entries(c.lowered).length > 0 && (
            <p>
              Confidence lowered:{" "}
              {Object.entries(c.lowered)
                .map(([name, to]) => `${label(name)} to ${to.toFixed(2)}`)
                .join(", ")}
            </p>
          )}
          <p className="text-muted-foreground">
            {c.severity_before === c.severity_after ? `Severity stays ${c.severity_after ?? "-"}` : `Severity from ${c.severity_before ?? "-"} to ${c.severity_after ?? "-"}`}
          </p>
          {c.model_error && <p className="text-st-fail">The model critic failed: {c.model_error}</p>}
        </>
      )}
    </Row>
  )
}
