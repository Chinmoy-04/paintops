import { ChevronDownIcon, OctagonXIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Steady } from "@/components/case/Steady"
import { Term } from "@/components/Term"
import { Spinner } from "@/components/ui/spinner"
import { isTerm, NODE_TERMS, TOOL_TERMS, type TermId } from "@/content/terms"
import { concludes, defectOf, FOCUS, readingsOf, sayCritic, strengthOf, type Case, type Reading, type SpecialistView } from "@/lib/case"
import { clean } from "@/lib/format"
import type { InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"
import type { Focus } from "@/world/stations"

/** `end`: the case as far as it is stored, while `c` is the moment on screen. It only says how much room to keep. */
type Props = { c: Case; end: Case; detail: InvestigationDetail | undefined; focus: Focus | null; onFocus: (f: Focus | null) => void }

/** What the specialists look at and what they found: one row each, the conclusion first, then its numbers, the rest on request. */
export function Evidence({ c, end, detail, focus, onFocus }: Props) {
  const critic = c.secondRound ? null : sayCritic(c)
  const later = sayCritic(end)
  const defect = defectOf(c.event)
  // before the plan is made, the rows wait in their places
  const rows: SpecialistView[] = c.specialists.length || c.ending || c.error ? c.specialists : end.planned.map((name) => ({ name, state: "queued", tool: null, calls: 0, log: [], finding: null }))
  return (
    <section aria-labelledby="evidence" className="panel min-w-0">
      <h2 id="evidence" className="px-5 pt-4 pb-3 text-lg font-semibold">
        What the <Term id="specialist">specialists</Term> found
      </h2>
      {rows.length === 0 ? (
        <p className={cn("border-t border-border px-5 py-4 text-sm text-muted-foreground", !c.ending && !c.error && !end.ending && !end.waitsFor && "min-h-[26rem]")}>
          {c.ending || c.error ? "No specialist was needed for this report." : "They start as soon as the report has been checked."}
        </p>
      ) : (
        <ul>
          {rows.map((s) => (
            <Row key={s.name} s={s} end={end.specialists.find((x) => x.name === s.name)} defect={defect ?? defectOf(end.event)} on={focus === FOCUS[s.name]} onFocus={onFocus} />
          ))}
        </ul>
      )}
      {(critic || (later && rows.length > 0)) && (
        <div className={ROW}>
          <Name id="critique" />
          <Steady sizes={[<p className="font-medium text-pretty">{later}</p>]} className={SAYS}>
            <p>{critic}</p>
          </Steady>
        </div>
      )}
      <Facts c={c} end={end} detail={detail} />
    </section>
  )
}

/** One grid for every row, and three sizes in the whole panel: its title, what a row says (1rem), and the details (0.875rem). */
const ROW = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-1.5 border-t border-border px-5 py-4 sm:grid-cols-[8.5rem_minmax(0,1fr)_1.75rem]"
const SAYS = "col-span-full font-medium text-pretty sm:col-span-1 sm:col-start-2"

function Name({ id, children }: { id: TermId; children?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-x-3 sm:flex-col sm:gap-y-1">
      <h3 className="font-semibold">
        <Term id={id} />
      </h3>
      {children}
    </div>
  )
}

const LEVEL = ["text-muted-foreground", "text-foreground", "text-foreground"]

const toolSays = (tool: string | null) => (tool && tool in TOOL_TERMS ? `It ${TOOL_TERMS[tool as keyof typeof TOOL_TERMS].plain}.` : "Choosing what to look up first.")
/** What a closed row shows of a finding: what is off, or else one reading. */
const brief = (readings: Reading[]) => {
  const off = readings.filter((r) => r.off)
  return off.length ? off : readings.slice(0, 1)
}

function Row({ s, end, defect, on, onFocus }: { s: SpecialistView; end: SpecialistView | undefined; defect: string | null; on: boolean; onFocus: (f: Focus | null) => void }) {
  const [open, setOpen] = useState(false)
  const id = `${s.name}_agent` as const
  const f = s.finding
  const strength = f ? strengthOf(f) : null
  const readings = f && f.status !== "failed" ? readingsOf(f, defect) : []
  const conclusion = f && f.status !== "failed" ? concludes(s.name, f, defect) : null
  const shown = open ? readings : brief(readings)
  // the readings this row will end with; while it works, these fill in, and the row keeps its size
  const last = end?.finding && end.finding.status !== "failed" ? brief(readingsOf(end.finding, defect)) : null
  const sofar = readingsOf({ tool_calls: s.log }, defect)
  const filling = last ? last.flatMap((r) => sofar.find((x) => x.label === r.label) ?? []) : sofar.slice(0, 2)
  const sizes =
    last && end?.finding
      ? [concludes(s.name, end.finding, defect) ?? clean(end.finding.hypothesis), ...new Set((end.finding.tool_calls ?? []).map((t) => toolSays(t.name)))].map((line) => (
          <div key={line} className="flex flex-col gap-2">
            <p className="font-medium text-pretty">{line}</p>
            <Readings rows={last} />
          </div>
        ))
      : []
  const queued = s.state === "queued"
  const working = s.state === "working"
  return (
    <li className={cn(ROW, "transition-colors duration-300", on && "bg-accent/50")}>
      <Name id={id}>
        <span className={cn("flex items-center gap-1.5 text-sm", queued ? "text-muted-foreground" : working ? "text-st-run" : s.state === "failed" ? "text-st-fail" : LEVEL[strength?.level ?? 0])}>
          {working ? <Spinner aria-hidden className="size-3.5" /> : s.state === "failed" ? <OctagonXIcon className="size-3.5" aria-hidden /> : <Signal level={strength?.level ?? 0} />}
          {queued ? "Waiting" : working ? "Working" : strength?.text}
        </span>
      </Name>
      <Steady sizes={sizes} className="col-span-full min-h-12 max-sm:order-last sm:col-span-1">
       <div className="flex flex-col gap-2">
        {queued ? null : working ? (
          <>
            <p className="font-medium text-pretty text-muted-foreground" aria-live="off">
              {toolSays(s.tool)}
            </p>
            <Readings rows={filling} />
          </>
        ) : f?.status === "failed" ? (
          <p>This check did not finish, so nothing is claimed about it. {f.error}</p>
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
                      {isTerm(name) ? <Term id={name} className="font-mono text-foreground" /> : <code className="text-foreground">{name}</code>}
                    </span>
                  ))}
                </p>
              </div>
            )}
          </>
        )}
       </div>
      </Steady>
      {f && f.status !== "failed" && !working && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open)
            onFocus(open ? null : FOCUS[s.name])
          }}
          title={open ? "Show less" : "Show all checks"}
          className="grid size-7 place-items-center self-start rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/60 pointer-coarse:-my-2.5 pointer-coarse:size-11"
        >
          <ChevronDownIcon className={cn("size-4 transition-transform duration-200", open && "rotate-180")} aria-hidden />
          <span className="sr-only">
            {open ? "Show less" : "Show all checks"}: {NODE_TERMS[id].label}
          </span>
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
    <dl className="flex flex-col gap-1 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="reading grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{r.term ? <Term id={r.term}>{r.label}</Term> : r.label}</dt>
          <dd className="text-muted-foreground">
            <span className="tabular text-foreground">{together(r.value)}</span>
            {r.normal && `, ${together(r.normal)}`}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The facts of the case that the page's title and its sentence do not say. */
function Facts({ c, end, detail }: { c: Case; end: Case; detail: InvestigationDetail | undefined }) {
  const e = c.event ?? detail?.event
  if (!e) return null
  const confidence = end.event?.model_confidence ?? e.model_confidence
  // [explanation, name, value, known by now]
  const facts: [TermId | null, string, ReactNode, boolean][] = [
    ["severity", "Severity", end.severity, c.severity !== null],
    ["recurrence", "Recurrence", end.recurrence, c.recurrence !== null],
    ["model_confidence", "Camera confidence", confidence?.toFixed(2), e.model_confidence !== null],
    [null, "Car", <span className="font-mono">{e.body_id}</span>, true],
  ]
  return (
    <dl className="flex flex-wrap gap-x-7 gap-y-1.5 border-t border-border px-5 py-4 text-sm">
      {facts.filter(([, , value]) => value != null).map(([id, label, value, known]) => (
        <div key={label} className={cn("flex gap-2", !known && "invisible")}>
          <dt className="text-muted-foreground">{id ? <Term id={id}>{label}</Term> : label}</dt>
          <dd className="tabular">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
