import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeftIcon, ArrowRightIcon, BoxIcon, Grid3x3Icon, RadioIcon } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { ScenarioList } from "@/components/demo/ScenarioList"
import { ErrorNote, Section } from "@/components/page"
import { BoothSign } from "@/components/plant/BoothSign"
import { enterBooth } from "@/components/plant/enter"
import { PlantPicture, PlantPlan } from "@/components/plant/Floor"
import { Readings, ScaleKey } from "@/components/plant/Scale"
import { WriteControls } from "@/components/read-only"
import { SeverityBadge, StatusBadge } from "@/components/status"
import { Term } from "@/components/Term"
import { Button, buttonVariants } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ImageGallery } from "@/components/vision/ImageGallery"
import { ImageUpload } from "@/components/vision/ImageUpload"
import { api } from "@/lib/api"
import { ago, clock, shortId, when, words } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import { boothName, boothState, byUrgency, COATS, defectName, levelsOf, list, lineName, sayAir, sayPlant, SIGN, type BoothState } from "@/lib/plant"
import { navigate } from "@/lib/router"
import { usePlantFeed } from "@/lib/sse"
import type { Booth, FeedItem, InvestigationSummary, Stats } from "@/lib/types"
import { cn } from "@/lib/utils"
import { setWorld, world } from "@/world/store"

const FLOOR_KEY = "paintops.floorView"
type View = "picture" | "plan"

/** From 80rem there is room for the picture beside the text; below, the booths' names would lie on it. */
const wide = matchMedia("(min-width: 80rem)")
const onWide = (fn: () => void) => {
  wide.addEventListener("change", fn)
  return () => wide.removeEventListener("change", fn)
}
/** The live 3D world is on screen (WorldLayer sets it on <html>); without it the plan takes the picture's place. */
const onLive = (fn: () => void) => {
  const o = new MutationObserver(fn)
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-world"] })
  return () => o.disconnect()
}
const isLive = () => document.documentElement.dataset.world === "live"

export function ControlRoom() {
  const feed = usePlantFeed()
  const qc = useQueryClient()
  const booths = useQuery({ queryKey: ["booths"], queryFn: api.booths, refetchInterval: 15_000 })
  const cases = useQuery({ queryKey: ["investigations"], queryFn: () => api.investigations(), refetchInterval: 10_000 })
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 10_000 })
  const [selected, setSelected] = useState<string | null | undefined>() // undefined: nothing has been chosen yet
  const [wish, setWish] = useState<View>(() => (localStorage.getItem(FLOOR_KEY) === "plan" ? "plan" : "picture"))
  const isWide = useSyncExternalStore(onWide, () => wide.matches)
  const live = useSyncExternalStore(onLive, isLive)
  const canPicture = isWide && live
  const view: View = canPicture ? wish : "plan"

  // A finished run changes the counts: refresh the numbers it touches.
  const finished = feed.items.find((i) => i.kind === "run_finished" || i.kind === "run_failed" || i.kind === "interrupt")
  const lastFinished = finished ? `${finished.investigation_id}:${finished.seq}` : null
  useEffect(() => {
    if (lastFinished === null) return
    for (const key of ["stats", "booths", "investigations", "tickets"]) qc.invalidateQueries({ queryKey: [key] })
  }, [lastFinished, qc])
  usePulses(feed.items, cases.data)

  const active = stats.data?.active_runs ?? 0
  const states = useMemo(() => new Map((booths.data ?? []).map((b) => [b.booth_id, boothState(b, cases.data ?? [], active)])), [booths.data, cases.data, active])
  useEffect(() => setWorld({ signs: Object.fromEntries([...states].map(([id, s]) => [id, SIGN[s]])) }), [states])
  useEffect(() => {
    setWorld({ highlight: selected ?? null })
    return () => setWorld({ highlight: null })
  }, [selected])

  const waiting = (cases.data ?? []).filter((c) => c.status === "awaiting_approval").sort(byUrgency)
  const labels = (cases.data ?? []).filter((c) => c.status === "awaiting_label")
  const off = (booths.data ?? []).filter((b) => sayAir(b))
  const booth = booths.data?.find((b) => b.booth_id === selected) ?? null
  const ready = booths.data && cases.data && stats.data
  const next = booth ? [...waiting, ...labels].find((c) => c.booth_id === booth.booth_id) : (waiting[0] ?? labels[0])
  const error = booths.error ?? cases.error ?? stats.error
  const floor = { booths: booths.data ?? [], states, selected: selected ?? null, onSelect: setSelected }

  return (
    <div className="flex flex-col">
      <div className="grid gap-x-8 gap-y-6 px-5 pt-10 pb-10 lg:min-h-[calc(100dvh-5rem)] lg:grid-cols-[clamp(21rem,28vw,25rem)_minmax(0,1fr)] lg:px-8">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-3">
            <h1 className="display text-[clamp(1.9rem,3.1vw,2.9rem)] text-nowrap! text-paint">Control room</h1>
            <p className="min-h-6 max-w-[42ch] text-pretty" aria-live="polite">
              {ready ? sayPlant(waiting.length, labels.length, off.length, active) : error ? "The plant's data could not be read." : "Reading the plant."}
            </p>
          </div>
          {error && <ErrorNote error={error} />}
          {next && (
            <a href={`#/investigations/${next.investigation_id}`} className={cn(buttonVariants({ size: "lg" }), "self-start")}>
              {next.status === "awaiting_label" ? "Name the defect" : booth ? `Review the case at ${boothName(booth.booth_id)}` : waiting.length > 1 ? "Review the most urgent case" : "Review the case"}
              <ArrowRightIcon data-icon="inline-end" />
            </a>
          )}
          {!ready ? (
            !error && <Skeleton className="h-56" />
          ) : booth ? (
            <BoothPanel booth={booth} state={states.get(booth.booth_id)!} cases={cases.data} onBack={() => setSelected(null)} />
          ) : (
            <Attention booths={booths.data} states={states} waiting={waiting} back={selected === null} onSelect={setSelected} />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4" data-plan={view === "plan" || undefined}>
          {canPicture && (
            <ToggleGroup
              value={[view]}
              onValueChange={(v: string[]) => {
                if (!v[0]) return
                localStorage.setItem(FLOOR_KEY, v[0])
                setWish(v[0] as View)
              }}
              variant="outline"
              aria-label="How the plant is shown"
              className="z-20 self-end"
            >
              <ToggleGroupItem value="picture"><BoxIcon aria-hidden />Plant</ToggleGroupItem>
              <ToggleGroupItem value="plan"><Grid3x3Icon aria-hidden />Plan</ToggleGroupItem>
            </ToggleGroup>
          )}
          {booths.data && (view === "picture" ? <PlantPicture {...floor} /> : <PlantPlan {...floor} />)}
          {booths.isPending && view === "plan" && <Skeleton className="h-96" />}
        </div>
      </div>

      <div className="flex flex-col gap-10 px-5 pb-6 lg:px-8">
        <Numbers s={stats.data} />
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Cases rows={cases.data} error={cases.error} booth={selected ?? null} onClear={() => setSelected(null)} />
          <LiveFeed items={feed.items} connected={feed.connected} />
        </div>
        <Section title="Panel photos" aside="The vision model names the defect. Where it is not sure, a person does.">
          <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
            <WriteControls><ImageUpload /></WriteControls>
            <ImageGallery />
          </div>
        </Section>
        <Section title="Start a test case" aside="Each run creates a new synthetic report and opens its page.">
          <ScenarioList className="max-w-3xl" />
        </Section>
      </div>
    </div>
  )
}

/** Each step that arrives lights up its booth's floor. What was in the feed when the page opened is not news. */
function usePulses(feed: FeedItem[], cases: InvestigationSummary[] | undefined) {
  const qc = useQueryClient()
  const seen = useRef(new Set<string>())
  useEffect(() => {
    if (!cases) return
    const boothOf = new Map(cases.map((c) => [c.investigation_id, c.booth_id]))
    let unknown = false
    for (const i of feed) {
      const key = `${i.investigation_id}:${i.seq}`
      if (seen.current.has(key)) continue
      const booth = boothOf.get(i.investigation_id)
      if (booth) {
        seen.current.add(key)
        world.pulses[booth] = performance.now()
      } else unknown = true // a run that has just started: the list does not have it yet
    }
    if (unknown) for (const key of ["investigations", "stats"]) qc.invalidateQueries({ queryKey: [key] })
    setWorld({})
  }, [feed, cases, qc])
}

/** The list and a booth's panel take each other's place. The keyboard goes along when the button it was on has gone. */
function useTakeFocus(on: boolean) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (on && document.activeElement === document.body) ref.current?.focus({ preventScroll: true })
  }, [on])
  return ref
}

const ORDER: BoothState[] = ["waiting", "failed", "drift", "running"]

/** The booths that need a look, and why. The others are normal, and one line says so. */
function Attention({ booths, states, waiting, back, onSelect }: { booths: Booth[]; states: Map<string, BoothState>; waiting: InvestigationSummary[]; back: boolean; onSelect: (id: string) => void }) {
  const rows = booths.filter((b) => states.get(b.booth_id) !== "ok").sort((a, b) => ORDER.indexOf(states.get(a.booth_id)!) - ORDER.indexOf(states.get(b.booth_id)!))
  const fine = booths.length - rows.length
  const title = useTakeFocus(back)
  return (
    <section aria-labelledby="attention" className="panel overflow-hidden">
      <h2 id="attention" ref={title} tabIndex={-1} className="outline-none px-4 pt-3.5 pb-3 text-lg font-semibold">
        {rows.length ? "Needs a look" : "Everything is normal"}
      </h2>
      <ul>
        {rows.map((b) => {
          const state = states.get(b.booth_id)!
          const mine = waiting.filter((c) => c.booth_id === b.booth_id)
          const defects = list([...new Set(mine.map((c) => defectName(c.defect_type).toLowerCase()))])
          const air = sayAir(b)
          return (
            <li key={b.booth_id} className="border-t border-border">
              <button type="button" onClick={() => onSelect(b.booth_id)} className="grid w-full grid-cols-[1.25rem_minmax(0,1fr)_1rem] gap-x-2.5 px-4 py-3 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset">
                <BoothSign state={state} className="mt-1" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold">{boothName(b.booth_id)}</span>
                  {state === "running" && <span className="text-sm">Agents are investigating a report.</span>}
                  {state === "failed" && <span className="text-sm">The last investigation stopped with an error.</span>}
                  {mine.length > 0 && (
                    <span className="text-sm">
                      {mine.length === 1 ? "1 case" : `${mine.length} cases`} to review: {defects}.
                    </span>
                  )}
                  {state === "waiting" && !mine.length && <span className="text-sm">A photo needs a name for its defect.</span>}
                  {air && <span className="text-sm text-muted-foreground">{air}</span>}
                </span>
                <ArrowRightIcon className="mt-1 size-4 text-muted-foreground" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
      {fine > 0 && (
        <p className="flex items-center gap-2.5 border-t border-border px-4 py-3 text-sm text-muted-foreground">
          <BoothSign state="ok" />
          {rows.length ? `The other ${fine === 1 ? "booth is" : `${fine} booths are`} normal.` : `All ${fine} booths are within their limits.`}
        </p>
      )}
    </section>
  )
}

function BoothPanel({ booth, state, cases, onBack }: { booth: Booth; state: BoothState; cases: InvestigationSummary[]; onBack: () => void }) {
  const recent = newestAt(cases, booth.booth_id).slice(0, 3)
  const coat = COATS[booth.booth_type]
  const title = useTakeFocus(true)
  return (
    <section aria-labelledby="booth" className="panel flex flex-col">
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-3">
        <div>
          <h2 id="booth" ref={title} tabIndex={-1} className="outline-none flex items-center gap-2 text-lg font-semibold">
            <BoothSign state={state} />
            {boothName(booth.booth_id)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {lineName(booth.production_line)}, {coat ? <Term id={coat.term} /> : booth.booth_type}, {when(booth.latest_telemetry?.ts)}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeftIcon data-icon="inline-start" />
          All booths
        </Button>
      </div>
      <div className="flex flex-col gap-3 border-t border-border px-4 py-3.5">
        <Readings levels={levelsOf(booth.latest_telemetry)} />
        <ScaleKey />
      </div>
      <CaseLinks cases={recent} />
      <div className="border-t border-border px-4 py-3">
        <Button variant="outline" size="lg" onClick={() => enterBooth(booth)}>
          Go into the booth
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </div>
    </section>
  )
}

/** A booth's cases, newest first, but those that wait for a person before all others. */
export const newestAt = (cases: InvestigationSummary[], booth: string) =>
  cases.filter((c) => c.booth_id === booth).sort((a, b) => Number(b.status.startsWith("awaiting")) - Number(a.status.startsWith("awaiting")))

/** The newest cases of one booth. */
export function CaseLinks({ cases }: { cases: InvestigationSummary[] }) {
  return (
    <ul className="border-t border-border py-1.5" aria-label="Newest cases">
      {cases.length === 0 && <li className="px-4 py-1.5 text-sm text-muted-foreground">No cases at this booth yet.</li>}
      {cases.map((c) => (
        <li key={c.investigation_id}>
          <a href={`#/investigations/${c.investigation_id}`} className="flex items-center justify-between gap-3 px-4 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset">
            <span className="truncate">
              {defectName(c.defect_type)} <span className="text-muted-foreground">{ago(c.created_at)}</span>
            </span>
            <StatusBadge status={c.status} />
          </a>
        </li>
      ))}
    </ul>
  )
}

function Numbers({ s }: { s: Stats | undefined }) {
  const items: [string, number | undefined, string?][] = [
    ["Inspection reports", s?.events_total],
    ["Investigations", s?.investigations_total],
    ["Running now", s?.active_runs],
    ["To review", s?.awaiting_approval, "#/review"],
    ["Photos to label", s?.awaiting_label, "#/review"],
    ["Tickets", s && Object.values(s.tickets_by_status).reduce((a, b) => a + b, 0), "#/tickets"],
  ]
  return (
    <dl className="panel flex flex-wrap gap-x-10 gap-y-2 px-5 py-3.5 text-sm">
      {items.map(([label, value, to]) => (
        <div key={label} className="flex items-baseline gap-2">
          <dt className="text-muted-foreground">{to ? <a href={to} className="underline underline-offset-4 hover:text-foreground">{label}</a> : label}</dt>
          <dd className="tabular text-base font-semibold">{value ?? "-"}</dd>
        </div>
      ))}
    </dl>
  )
}

function Cases({ rows, error, booth, onClear }: { rows: InvestigationSummary[] | undefined; error: unknown; booth: string | null; onClear: () => void }) {
  const shown = (rows ?? []).filter((r) => !booth || r.booth_id === booth).slice(0, 12)
  return (
    <Section
      title={booth ? `Cases at ${boothName(booth)}` : "Newest cases"}
      aside={booth ? <button type="button" onClick={onClear} className="underline underline-offset-4 hover:text-foreground">Show all booths</button> : undefined}
    >
      {!rows ? (
        error ? <p className="panel px-4 py-6 text-sm text-muted-foreground">The cases could not be read.</p> : <Skeleton className="h-40" />
      ) : shown.length === 0 ? (
        <Empty className="panel py-10">
          <EmptyHeader>
            <EmptyTitle>No cases {booth ? `at ${boothName(booth)}` : "yet"}</EmptyTitle>
            <EmptyDescription>An inspection report starts one. You can start a test case at the end of this page.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="panel overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Defect</TableHead>
                <TableHead>Booth</TableHead>
                <TableHead className="max-sm:hidden"><Term id="severity" /></TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right max-sm:hidden">Started</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => (
                <TableRow key={r.investigation_id} className="cursor-pointer" onClick={() => navigate({ name: "investigation", id: r.investigation_id })}>
                  <TableCell>
                    <a href={`#/investigations/${r.investigation_id}`} className="font-medium" onClick={(e) => e.stopPropagation()}>
                      {defectName(r.defect_type)}
                    </a>
                  </TableCell>
                  <TableCell className="tabular">{boothName(r.booth_id)}</TableCell>
                  <TableCell className="max-sm:hidden"><SeverityBadge severity={r.severity} /></TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell className="tabular text-right text-muted-foreground max-sm:hidden">{ago(r.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Section>
  )
}

const KIND_TEXT: Record<string, string> = {
  run_started: "run started",
  run_finished: "run finished",
  run_failed: "run failed",
  interrupt: "paused for a person",
  node: "done",
}

function LiveFeed({ items, connected }: { items: FeedItem[]; connected: boolean }) {
  return (
    <Section
      title="Live steps"
      aside={
        <span className={cn("flex items-center gap-1", connected ? "text-st-ok" : "text-muted-foreground")}>
          <RadioIcon className="size-3" aria-hidden />
          {connected ? "listening" : "connecting"}
        </span>
      }
    >
      {items.length === 0 ? (
        <p className="panel px-4 py-6 text-sm text-muted-foreground">
          The agents' steps appear here as they happen. Nothing has run since this page opened.
        </p>
      ) : (
        <ol className="flex max-h-[480px] flex-col panel overflow-y-auto" aria-live="polite">
          <AnimatePresence initial={false}>
            {items.map((it) => (
              <motion.li
                key={`${it.investigation_id}-${it.seq}`}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="border-b border-border last:border-b-0"
              >
                <a href={`#/investigations/${it.investigation_id}`} className="grid grid-cols-[64px_minmax(0,1fr)] gap-2 px-3 py-1.5 text-xs hover:bg-accent">
                  <span className="tabular text-muted-foreground">{clock(it.ts)}</span>
                  <span className="truncate">
                    <span className="font-mono text-muted-foreground">{shortId(it.investigation_id)}</span>{" "}
                    {it.kind === "node" ? (
                      <>
                        <span className="text-foreground">{nodeLabel(it.node)}</span> done
                      </>
                    ) : (
                      <span className={cn(it.kind === "interrupt" && "text-st-wait", it.kind === "run_failed" && "text-st-fail")}>
                        {KIND_TEXT[it.kind] ?? it.kind}
                        {it.status ? `: ${words(it.status)}` : ""}
                      </span>
                    )}
                  </span>
                </a>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      )}
    </Section>
  )
}
