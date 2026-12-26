import { Row, Says } from "@/components/investigation/Row"
import { Term } from "@/components/Term"
import { isTerm } from "@/content/terms"
import { clean, words } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import type { InvestigationDetail } from "@/lib/types"

/** The specialists' findings as they wrote them. Each is a hypothesis with its confidence and evidence. */
export function FindingsPanel({ detail }: { detail: InvestigationDetail }) {
  if (!detail.findings.length) {
    return (
      <p className="p-5 text-sm text-muted-foreground">
        {detail.status === "processing" ? "The specialists are still gathering evidence." : "This run produced no findings."}
      </p>
    )
  }
  const sources = [...new Map((detail.sop_references ?? []).map((r) => [r.chunk_id ?? r.doc_id, r])).values()]
  // without a model the joint cause is only the findings' own sentences put together: not worth reading twice
  const joint = detail.suspected_cause && !detail.findings.some((f) => detail.suspected_cause!.includes(f.hypothesis)) ? detail.suspected_cause : null
  return (
    <>
      {joint && (
        <Row name="Together" note={<Term id="hypothesis">Hypothesis</Term>}>
          <Says>{joint}</Says>
        </Row>
      )}
      {detail.findings.map((f) => (
        <Row
          key={f.specialist}
          name={<Named id={`${f.specialist}_agent`} />}
          note={
            f.status === "failed" ? (
              <span className="text-st-fail">Failed, not checked</span>
            ) : (
              <>
                <Term id="confidence">Confidence</Term> <span className="tabular text-foreground">{f.confidence.toFixed(2)}</span>
              </>
            )
          }
        >
          <Says>{clean(f.status === "failed" ? (f.error ?? f.hypothesis) : f.hypothesis)}</Says>
          {f.critic_note && (
            <p className="text-st-wait">
              The critic lowered the confidence from {f.confidence_before_critic?.toFixed(2)}: {f.critic_note}
            </p>
          )}
          {f.evidence.length > 0 && (
            <ul className="flex flex-col gap-1 text-muted-foreground">
              {f.evidence.map((e) => (
                <li key={e}>{clean(e)}</li>
              ))}
            </ul>
          )}
          {f.tool_calls && f.tool_calls.length > 0 && (
            <p className="text-muted-foreground">
              <Term id="tool_call">Tools</Term>: <span className="font-mono break-words">{[...new Set(f.tool_calls.map((t) => t.name))].join(", ")}</span>
            </p>
          )}
        </Row>
      ))}
      {sources.length > 0 && (
        <Row name="Procedures" note={<Term id="sop" />}>
          <ul className="flex flex-col gap-1">
            {sources.map((r) => (
              <li key={r.chunk_id ?? r.doc_id} className="grid gap-x-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
                <span className="font-mono text-muted-foreground">{r.chunk_id ?? r.doc_id}</span>
                <span>{clean(r.title).replace(r.doc_id, "").replace(/^\s*-\s*/, "")}</span>
              </li>
            ))}
          </ul>
        </Row>
      )}
      <Row name="Written by">
        <p>{detail.analysis_provider === "demo_scripted" ? <Term id="demo_scripted">scripted agents (demo mode)</Term> : words(detail.analysis_provider) || "an unknown model"}</p>
      </Row>
    </>
  )
}

/** A step's name, with its explanation when there is one. */
function Named({ id }: { id: string }) {
  return isTerm(id) ? <Term id={id} /> : nodeLabel(id)
}
