import { Term } from "@/components/Term"
import { isTerm } from "@/content/terms"
import { clean, words } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import type { InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

/** The specialists' findings. Each is a hypothesis with its confidence and evidence. */
export function FindingsPanel({ detail }: { detail: InvestigationDetail }) {
  if (!detail.findings.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {detail.status === "processing" ? "The specialists are still gathering evidence." : "This run produced no findings."}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      {detail.suspected_cause && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">Suspected cause (<Term id="hypothesis">hypothesis</Term>)</h3>
          <p className="text-sm text-muted-foreground">{detail.suspected_cause}</p>
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {detail.findings.map((f) => (
          <li key={f.specialist} className={cn("flex flex-col gap-2 panel p-3", f.status === "failed" ? "border-st-fail/50" : "border-border")}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium"><Named id={`${f.specialist}_agent`} /></span>
              {f.status === "failed" ? (
                <span className="text-xs font-medium text-st-fail">Failed, not checked</span>
              ) : (
                <span className="tabular text-xs text-muted-foreground">
                  <Term id="confidence">confidence</Term> <span className="text-foreground">{f.confidence.toFixed(2)}</span>
                </span>
              )}
            </div>
            <p className="text-sm">{f.status === "failed" ? (f.error ?? f.hypothesis) : f.hypothesis}</p>
            {f.critic_note && (
              <p className="text-xs text-st-wait">
                Critic lowered confidence from {f.confidence_before_critic?.toFixed(2)}: {f.critic_note}
              </p>
            )}
            {f.evidence.length > 0 && (
              <ul className="flex list-disc flex-col gap-0.5 pl-4 text-xs text-muted-foreground marker:text-muted-foreground/50">
                {f.evidence.map((e) => (
                  <li key={e}>{clean(e)}</li>
                ))}
              </ul>
            )}
            {f.tool_calls && f.tool_calls.length > 0 && (
              <p className="text-xs text-muted-foreground">
                <Term id="tool_call">Tools</Term>: <span className="font-mono">{f.tool_calls.map((t) => t.name).join(", ")}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      {detail.sop_references && detail.sop_references.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold"><Term id="sop" /> references</h3>
          <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
            {[...new Map(detail.sop_references.map((r) => [r.chunk_id ?? r.doc_id, r])).values()].map((r) => (
              <li key={r.chunk_id ?? r.doc_id}>
                <span className="font-mono text-foreground">{r.chunk_id ?? r.doc_id}</span> {clean(r.title).replace(r.doc_id, "").replace(/^\s*-\s*/, "")}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Written by: {detail.analysis_provider === "demo_scripted" ? <Term id="demo_scripted">scripted agents (demo mode)</Term> : words(detail.analysis_provider) || "-"}</p>
    </div>
  )
}

/** A step's name, with its explanation when there is one. */
function Named({ id }: { id: string }) {
  return isTerm(id) ? <Term id={id} /> : nodeLabel(id)
}
