import { ChevronDownIcon, OctagonXIcon } from "lucide-react"
import { useState } from "react"
import { Term } from "@/components/Term"
import { Spinner } from "@/components/ui/spinner"
import { isTerm, NODE_TERMS, TOOL_TERMS } from "@/content/terms"
import { concludes, defectOf, FOCUS, readingsOf, sayCritic, strengthOf, type Case, type Reading, type SpecialistView } from "@/lib/case"
import { clean, words } from "@/lib/format"
import type { InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"
import type { Focus } from "@/world/stations"

type Props = { c: Case; detail: InvestigationDetail | undefined; focus: Focus | null; onFocus: (f: Focus | null) => void }

/** What the specialists look at and what they found: one row each, the conclusion first, then its numbers, the rest on request. */
export function Evidence({ c, detail, focus, onFocus }: Props) {
  const critic = sayCritic(c)
  const defect = defectOf(c.event)
  return (
    <section aria-labelledby="evidence" className="panel min-w-0">
      <h2 id="evidence" className="px-5 pt-4 pb-3 text-lg font-semibold">
        What the <Term id="specialist">specialists</Term> found
      </h2>
      {c.specialists.length === 0 ? (
        <p className="border-t border-border px-5 py-4 text-sm text-muted-foreground">
          {c.ending || c.error ? "No specialist was needed for this report." : "They start as soon as the report has been checked."}
        </p>
      ) : (
        <ul>
          {c.specialists.map((s) => (
            <Row key={s.name} s={s} defect={defect} on={focus === FOCUS[s.name]} onFocus={onFocus} />
          ))}
        </ul>
      )}
      {critic && !c.secondRound && (
        <p className="border-t border-border px-5 py-3.5 text-sm">
          <Term id="critique" className="font-semibold">
            Critic
          </Term>
          <span className="text-muted-foreground"> tests the conclusion. </span>
          {critic} <Term id="severity">Severity</Term>: <strong className="font-semibold">{c.severity ?? "-"}</strong>.
        </p>
      )}
      <Facts c={c} detail={detail} />
    </section>
  )
}

const LEVEL = ["text-muted-foreground", "text-foreground", "text-foreground font-semibold"]

function Row({ s, defect, on, onFocus }: { s: SpecialistView; defect: string | null; on: boolean; onFocus: (f: Focus | null) => void }) {
  const [open, setOpen] = useState(false)
  const id = `${s.name}_agent` as const
  const f = s.finding
  const strength = f ? strengthOf(f) : null
  const readings = f && f.status !== "failed" ? readingsOf(f, defect) : []
  const conclusion = f && f.status !== "failed" ? concludes(s.name, f, defect) : null
  const off = readings.filter((r) => r.off)
  const shown = open ? readings : off.length ? off : readings.slice(0, 1)
  const working = s.state === "working"
  return (
    <li className={cn("grid gap-x-5 gap-y-2 border-t border-border px-5 py-3.5 transition-colors duration-300 sm:grid-cols-[10.5rem_minmax(0,1fr)_auto]", on && "bg-accent/50")}>
      <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
        <h3 className="font-semibold">
          <Term id={id} />
          <span className="block text-xs font-normal text-muted-foreground">{NODE_TERMS[id].plain}</span>
        </h3>
        <span className={cn("flex items-center gap-1.5 text-sm", working ? "text-st-run" : s.state === "failed" ? "text-st-fail" : LEVEL[strength?.level ?? 0])}>
          {working ? <Spinner aria-hidden className="size-3.5" /> : s.state === "failed" ? <OctagonXIcon className="size-3.5" aria-hidden /> : <Signal level={strength?.level ?? 0} />}
          {working ? "Working" : strength?.text}
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        {working ? (
          <>
            <p className="text-sm text-muted-foreground" aria-live="off">
              {s.tool && s.tool in TOOL_TERMS ? `It ${TOOL_TERMS[s.tool as keyof typeof TOOL_TERMS].plain}.` : "Choosing what to look up first."}
            </p>
            <Readings rows={readingsOf({ tool_calls: s.log }, defect)} />
          </>
        ) : f?.status === "failed" ? (
          <p className="text-sm">This check did not finish, so nothing is claimed about it. {f.error}</p>
        ) : (
          <>
            <p className="font-medium text-pretty">{conclusion ?? clean(f?.hypothesis)}</p>
            {shown.length > 0 && <Readings rows={shown} />}
            {open && f && (
              <div className="flex flex-col gap-2 border-t border-border pt-2.5 text-sm">
                {conclusion && (
                  <p>
                    <Term id="hypothesis" className="font-semibold">
                      Hypothesis
                    </Term>
                    : {clean(f.hypothesis)}
                  </p>
                )}
                <p className="text-muted-foreground">
                  <Term id="confidence">Confidence</Term> <span className="tabular text-foreground">{f.confidence.toFixed(2)}</span>
                  {f.critic_note && ` (lowered by the critic from ${f.confidence_before_critic?.toFixed(2)})`}. Tools it used:{" "}
                  {[...new Set((f.tool_calls ?? []).map((t) => t.name))].map((name, i) => (
                    <span key={name}>
                      {i > 0 && ", "}
                      {isTerm(name) ? <Term id={name} className="font-mono text-xs text-foreground" /> : <code className="text-xs text-foreground">{name}</code>}
                    </span>
                  ))}
                </p>
              </div>
            )}
          </>
        )}
      </div>
      {f && f.status !== "failed" && !working && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open)
            onFocus(open ? null : FOCUS[s.name])
          }}
          className="flex min-h-6 items-center gap-1 self-start rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/60 pointer-coarse:min-h-11"
        >
          <ChevronDownIcon className={cn("size-4 transition-transform duration-200", open && "rotate-180")} aria-hidden />
          {open ? "Less" : "All checks"}
          <span className="sr-only"> ({NODE_TERMS[id].label})</span>
        </button>
      )}
    </li>
  )
}

/** Three bars like a gauge, so the strength can be read without colour. */
function Signal({ level }: { level: 0 | 1 | 2 }) {
  return (
    <span className="flex items-end gap-0.5" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className={cn("w-1 rounded-[1px]", ["h-1.5", "h-2.5", "h-3.5"][i], i <= level ? "bg-current" : "bg-lane")} />
      ))}
    </span>
  )
}

/** A number and its unit stay on one line. */
const together = (s: string) => s.replace(/(\d) (%|m\/s|°C|Pa|s|days|hours)(?=\W|$)/g, "$1\u00a0$2")

function Readings({ rows }: { rows: Reading[] }) {
  if (!rows.length) return null
  return (
    <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
      {rows.map((r) => (
        <div key={r.label} className="reading min-w-0">
          <dt className="text-xs text-muted-foreground">{r.term ? <Term id={r.term}>{r.label}</Term> : r.label}</dt>
          <dd>
            <span className={cn("tabular", r.off && "font-semibold")}>{together(r.value)}</span>
            {r.normal && <span className="text-muted-foreground">, {together(r.normal)}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The report itself: what the line sent. */
function Facts({ c, detail }: { c: Case; detail: InvestigationDetail | undefined }) {
  const e = c.event ?? detail?.event
  if (!e) return null
  return (
    <p className="border-t border-border px-5 py-3.5 text-sm text-muted-foreground">
      The report: <span className="text-foreground">{words(defectOf(e)) || "a photo without a name for the defect"}</span> on car <span className="font-mono text-xs text-foreground">{e.body_id}</span>, {e.booth_id}
      {e.model_confidence !== null && (
        <>
          , <Term id="model_confidence">camera confidence</Term> <span className="tabular text-foreground">{e.model_confidence.toFixed(2)}</span>
        </>
      )}
      {c.recurrence !== null && (
        <>
          , <Term id="recurrence">recurrence</Term> <span className="tabular text-foreground">{c.recurrence}</span>
        </>
      )}
      .
    </p>
  )
}
