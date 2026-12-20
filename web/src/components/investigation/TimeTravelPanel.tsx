import { useMutation, useQuery } from "@tanstack/react-query"
import { GitCompareArrowsIcon, GitForkIcon } from "lucide-react"
import { useState } from "react"
import { modelLabel } from "@/components/models/ModelSwitch"
import { ErrorNote } from "@/components/page"
import { StatusBadge } from "@/components/status"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"
import { nodeLabel } from "@/lib/graph"
import type { Checkpoint, ForkEdits, InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

const DEFECTS = ["orange_peel", "runs_sags", "dust_inclusion", "uneven_coverage", "fisheye_craters", "color_mismatch"]

/** Phase 10: fork this investigation from one of its checkpoints, with edited state. */
export function TimeTravelPanel({ detail, running }: { detail: InvestigationDetail; running: boolean }) {
  const id = detail.investigation_id
  const checkpoints = useQuery({ queryKey: ["checkpoints", id, detail.updated_at], queryFn: () => api.checkpoints(id) })
  const [picked, setPicked] = useState<string | null>(null)
  const [defect, setDefect] = useState("")
  const [confidence, setConfidence] = useState("")
  const [humidity, setHumidity] = useState("")
  const [recurrence, setRecurrence] = useState("")
  const fork = useMutation({
    mutationFn: (edits: ForkEdits) => api.fork(id, picked!, edits),
    onSuccess: (r) => {
      window.location.hash = `#/compare/${id}/${r.investigation_id}`
    },
  })

  // Only checkpoints with something left to run can be forked; the input checkpoint can't.
  const forkable = (checkpoints.data ?? []).filter((c) => c.next.length > 0 && c.parent_checkpoint_id)
  const chosen = forkable.find((c) => c.checkpoint_id === picked)

  // Phase 12 A/B: the same event and plan, re-run from just before the specialists on
  // another model. The earliest checkpoint whose next nodes are specialists (history is
  // newest first) is the first round, not the critic's send-back.
  const models = useQuery({ queryKey: ["models"], queryFn: api.models, retry: 0 })
  const agent = useQuery({ queryKey: ["agent", id, detail.updated_at], queryFn: () => api.agent(id) })
  const beforeSpecialists = [...forkable].reverse().find((c) => c.next.some((n) => n.endsWith("_agent")))
  const runModel = agent.data?.llm_model ?? null
  const others = (models.data?.available ?? []).filter((m) => m !== runModel)
  const [modelB, setModelB] = useState("")
  const ab = useMutation({
    mutationFn: () => api.fork(id, beforeSpecialists!.checkpoint_id, {}, modelB || others[0]),
    onSuccess: (r) => window.location.assign(`#/compare/${id}/${r.investigation_id}`),
  })
  const canAB = !detail.fork_of && !running && models.data && !models.data.demo_mode && others.length > 0

  const submit = () => {
    const edits: ForkEdits = {}
    const event: NonNullable<ForkEdits["event"]> = {}
    if (defect) event.defect_type = defect
    if (confidence) event.model_confidence = Number(confidence)
    if (humidity) event.telemetry = { humidity_pct: Number(humidity) }
    if (Object.keys(event).length) edits.event = event
    if (recurrence) edits.recurrence_count = Number(recurrence)
    fork.mutate(edits)
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs text-muted-foreground">
        A fork copies the state at a checkpoint into a new run, applies your edits, and continues from there. The original
        is not changed. A fork is a what-if run: it cannot be approved and writes no memory.
      </p>

      {detail.forks.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">Forks of this investigation</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {detail.forks.map((f) => (
              <li key={f.investigation_id} className="flex items-center gap-2">
                <a href={`#/compare/${id}/${f.investigation_id}`} className="font-mono text-xs underline underline-offset-4">
                  {f.investigation_id.slice(0, 8)}
                </a>
                <StatusBadge status={f.status} />
                <span className="truncate text-xs text-muted-foreground">{JSON.stringify(f.edits ?? {})}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canAB && (
        <div className="flex flex-col gap-2 rounded-sm border border-border p-3">
          <h3 className="text-sm font-semibold">A/B: the same event on another model</h3>
          <p className="text-xs text-muted-foreground">
            This run used {modelLabel(runModel)}. The A/B run starts from just before the specialists, with the same event and
            plan, and the specialists, critic and severity are worked out again by the other model.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Model for the A/B run"
              value={modelB || others[0]}
              onChange={(e) => setModelB(e.target.value)}
              className="h-9 rounded-sm border border-input bg-transparent px-2 text-sm"
            >
              {others.map((m) => (
                <option key={m} value={m}>
                  {modelLabel(m)}
                </option>
              ))}
            </select>
            <Button type="button" onClick={() => ab.mutate()} disabled={!beforeSpecialists || ab.isPending}>
              {ab.isPending ? <Spinner data-icon="inline-start" /> : <GitCompareArrowsIcon data-icon="inline-start" />}
              Run A/B and compare
            </Button>
          </div>
          {!beforeSpecialists && checkpoints.data && <p className="text-xs text-muted-foreground">No checkpoint before the specialists.</p>}
          {ab.isError && <ErrorNote error={ab.error} />}
        </div>
      )}

      {detail.fork_of ? (
        <p className="text-sm text-muted-foreground">
          This is a fork of{" "}
          <a href={`#/compare/${detail.fork_of}/${id}`} className="font-mono underline underline-offset-4">
            {detail.fork_of.slice(0, 8)}
          </a>
          . Fork the original instead.
        </p>
      ) : running ? (
        <p className="text-sm text-muted-foreground">The run is still going; fork it when it has stopped.</p>
      ) : checkpoints.isError ? (
        <ErrorNote error={checkpoints.error} />
      ) : !checkpoints.data ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold">1. Pick a checkpoint</h3>
            <ol className="flex max-h-64 flex-col gap-1 overflow-auto">
              {[...forkable].reverse().map((c) => (
                <CheckpointRow key={c.checkpoint_id} c={c} active={c.checkpoint_id === picked} onPick={() => setPicked(c.checkpoint_id)} />
              ))}
            </ol>
          </div>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <h3 className="text-sm font-semibold">2. Edit the state (empty = keep)</h3>
            <FieldGroup className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="tt-defect">Defect type</FieldLabel>
                <select
                  id="tt-defect"
                  value={defect}
                  onChange={(e) => setDefect(e.target.value)}
                  className="h-9 rounded-sm border border-input bg-transparent px-2 text-sm"
                >
                  <option value="">keep ({detail.event?.defect_type})</option>
                  {DEFECTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>
              <Field>
                <FieldLabel htmlFor="tt-conf">Model confidence</FieldLabel>
                <Input id="tt-conf" type="number" min={0} max={1} step={0.01} value={confidence} onChange={(e) => setConfidence(e.target.value)} placeholder={String(detail.event?.model_confidence ?? "")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="tt-hum">Humidity %</FieldLabel>
                <Input id="tt-hum" type="number" min={0} max={100} step={0.1} value={humidity} onChange={(e) => setHumidity(e.target.value)} placeholder={String(detail.event?.telemetry?.humidity_pct ?? "")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="tt-rec">Recurrence count</FieldLabel>
                <Input id="tt-rec" type="number" min={0} step={1} value={recurrence} onChange={(e) => setRecurrence(e.target.value)} placeholder={String(detail.recurrence_count ?? "")} />
              </Field>
            </FieldGroup>
            <FieldDescription>
              Edits act only on nodes that run after the checkpoint: a new defect type changes the plan only if you fork before
              Plan.
            </FieldDescription>
            <Button type="submit" disabled={!chosen || fork.isPending} className="self-start">
              {fork.isPending ? <Spinner data-icon="inline-start" /> : <GitForkIcon data-icon="inline-start" />}
              Fork and compare
            </Button>
            {fork.isError && <ErrorNote error={fork.error} />}
          </form>
        </>
      )}
    </div>
  )
}

function CheckpointRow({ c, active, onPick }: { c: Checkpoint; active: boolean; onPick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        aria-pressed={active}
        className={cn(
          "flex w-full items-center gap-2 rounded-sm border px-2 py-1.5 text-left text-xs transition-colors duration-150",
          active ? "border-st-wait bg-st-wait/10" : "border-border hover:bg-muted/50",
        )}
      >
        <span className="tabular w-10 text-muted-foreground">step {c.step}</span>
        <span>before {c.next.map(nodeLabel).join(", ")}</span>
        <span className="tabular ml-auto text-muted-foreground">
          {c.summary.findings} findings{c.summary.severity ? `, ${c.summary.severity}` : ""}
        </span>
      </button>
    </li>
  )
}
