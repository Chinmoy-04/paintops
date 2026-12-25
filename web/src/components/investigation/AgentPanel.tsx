import { useQuery } from "@tanstack/react-query"
import { ErrorNote } from "@/components/page"
import { Term } from "@/components/Term"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { words } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import type { AgentState } from "@/lib/types"
import { cn } from "@/lib/utils"

const label = (name: string) => nodeLabel(`${name}_agent`)

/** `known`: a recorded run brings its own. Phase 10: what the agents remembered, how the supervisor planned, what the critic said. */
export function AgentPanel({ id, refreshKey, known }: { id: string; refreshKey: unknown; known?: AgentState }) {
  const agent = useQuery({ queryKey: ["agent", id, refreshKey], queryFn: () => api.agent(id), enabled: !known })
  const a = known ?? agent.data
  if (!known && agent.isError) return <ErrorNote error={agent.error} />
  if (!a) return <Skeleton className="h-60" />
  return (
    <div className="flex flex-col gap-6">
      <Memory a={a} />
      <Plan a={a} />
      <Critic a={a} />
    </div>
  )
}

function Section({ title, hint, children }: { title: React.ReactNode; hint: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  )
}

function Memory({ a }: { a: AgentState }) {
  const cases = a.memories?.similar_cases ?? []
  const issues = a.memories?.known_issues ?? []
  return (
    <Section title={<Term id="recall_memory">Memory</Term>} hint="Recalled at the start from past investigations (semantic search). Context, not proof.">
      {!a.memories ? (
        <p className="text-sm text-muted-foreground">Not recalled yet.</p>
      ) : cases.length === 0 && issues.length === 0 ? (
        <p className="text-sm text-muted-foreground">No similar past case and no known issue at this booth.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {cases.map((c) => (
            <li key={c.investigation_id} className="flex flex-col gap-1 panel p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <a href={`#/investigations/${c.investigation_id}`} className="font-mono text-xs underline underline-offset-4">
                  {c.investigation_id.slice(0, 8)}
                </a>
                <span>
                  {words(c.defect_type)} at {c.booth_id}
                </span>
                <Outcome outcome={c.outcome} />
                <span className="tabular ml-auto text-xs text-muted-foreground">similarity {c.score.toFixed(2)}</span>
              </div>
              {c.suspected_cause && <p className="text-xs text-muted-foreground">{c.suspected_cause}</p>}
              {c.review_comment && <p className="text-xs">Reviewer: "{c.review_comment}"</p>}
              {c.revision_notes.length > 0 && <p className="text-xs">Revision notes: {c.revision_notes.join(" | ")}</p>}
            </li>
          ))}
          {issues.map((i) => (
            <li key={i.defect_type} className="rounded-sm border border-dashed border-border p-3 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Known issue at {i.booth_id}:</span> {words(i.defect_type)}, approved{" "}
              <span className="tabular">{i.approved}</span>, rejected <span className="tabular">{i.rejected}</span>, monitored{" "}
              <span className="tabular">{i.monitored}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Outcome({ outcome }: { outcome: string }) {
  return (
    <span
      className={cn(
        "rounded-sm px-1.5 text-xs",
        outcome === "approved" ? "bg-st-ok/15 text-st-ok" : outcome === "rejected" ? "bg-st-fail/15 text-st-fail" : "bg-muted text-muted-foreground",
      )}
    >
      {outcome}
    </span>
  )
}

function Plan({ a }: { a: AgentState }) {
  const p = a.plan
  return (
    <Section title={<Term id="plan_investigation">Plan</Term>} hint="The fixed defect map always runs. The supervisor may add specialists or a second round; it never removes one.">
      {!p ? (
        <p className="text-sm text-muted-foreground">Not planned yet.</p>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            Fixed map: {p.base.map(label).join(", ")}
            {p.added.length > 0 && (
              <>
                {" "}
                <span className="text-st-wait">+ added {p.added.map(label).join(", ")}</span>
              </>
            )}
          </p>
          {p.second_round.length > 0 && <p>Second round asked for: {p.second_round.map(label).join(", ")}</p>}
          {p.reasons.map((r) => (
            <p key={r} className="text-xs text-muted-foreground">
              Why: {r}
            </p>
          ))}
          <p className="text-xs text-muted-foreground">
            Decided by: {p.source === "rules+model" ? "rules and the model" : "rules"}
            {p.error && <span className="text-st-fail"> (model call failed: {p.error})</span>}
          </p>
        </div>
      )}
    </Section>
  )
}

function Critic({ a }: { a: AgentState }) {
  const c = a.critique
  const sentBack = a.critique_round && a.critique_round > 1
  return (
    <Section title={<Term id="critique">Critic</Term>} hint="Checks for missing checks and unsupported claims. Can lower confidence and send back once; never raises severity.">
      {!c ? (
        <p className="text-sm text-muted-foreground">The critic has not run yet.</p>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            {sentBack ? (
              <span className="text-st-wait">Sent back once for another round, then passed on its second pass.</span>
            ) : Object.keys(c.send_back).length ? (
              <span className="text-st-wait">Sending back: {Object.keys(c.send_back).map(label).join(", ")}</span>
            ) : (
              "Passed on its first pass."
            )}{" "}
            <span className="text-muted-foreground">
              Severity {c.severity_before ?? "-"} → {c.severity_after ?? "-"}
            </span>
          </p>
          {c.issues.length === 0 ? (
            <p className="text-xs text-muted-foreground">No issue found.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {c.issues.map((i, n) => (
                <li key={n} className="text-xs">
                  <span className={cn("font-medium", i.kind === "missing_check" ? "text-st-wait" : i.kind === "unsupported_claim" ? "text-st-fail" : "text-muted-foreground")}>{words(i.kind)}</span>{" "}
                  ({label(i.specialist)}): <span className="text-muted-foreground">{i.detail}</span>
                </li>
              ))}
            </ul>
          )}
          {Object.entries(c.lowered).length > 0 && (
            <p className="text-xs">
              Confidence lowered:{" "}
              {Object.entries(c.lowered)
                .map(([name, to]) => `${label(name)} to ${to.toFixed(2)}`)
                .join(", ")}
            </p>
          )}
          {c.model_error && <p className="text-xs text-st-fail">Model critic failed: {c.model_error}</p>}
        </div>
      )}
    </Section>
  )
}
