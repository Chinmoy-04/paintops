import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PlayIcon, RadioIcon } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { lazy, Suspense, useEffect, useState } from "react"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { WriteControls } from "@/components/read-only"
import { SeverityBadge, StatusBadge, SyntheticStamp } from "@/components/status"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { NumberTicker } from "@/components/ui/number-ticker"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ImageGallery } from "@/components/vision/ImageGallery"
import { ImageUpload } from "@/components/vision/ImageUpload"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import { ago, clock, shortId, words } from "@/lib/format"
import { nodeLabel } from "@/lib/graph"
import { navigate } from "@/lib/router"
import { usePlantFeed } from "@/lib/sse"
import type { Booth, FeedItem } from "@/lib/types"
import { cn } from "@/lib/utils"
import { hasWebGL } from "@/lib/webgl"

// The 3D floor is its own chunk: three.js is only downloaded when someone picks 3D.
const PlantFloor3D = lazy(() => import("@/components/plant3d/PlantFloor3D"))
const WEBGL = hasWebGL()
const FLOOR_KEY = "paintops.floorView"
type Dim = "2d" | "3d"
// 2D is the default; a remembered 3D choice applies on wide screens with WebGL only.
const initialDim = (): Dim =>
  WEBGL && window.matchMedia("(min-width: 768px)").matches && localStorage.getItem(FLOOR_KEY) === "3d" ? "3d" : "2d"

type View = "shift" | "demo"

export function ControlRoom() {
  const [view, setView] = useState<View>(() => (localStorage.getItem("paintops.view") as View) ?? "shift")
  useEffect(() => localStorage.setItem("paintops.view", view), [view])
  const feed = usePlantFeed()
  const qc = useQueryClient()

  // A finished run changes the counts: refresh the numbers it touches.
  const finished = feed.items.find((i) => i.kind === "run_finished" || i.kind === "run_failed")
  const lastFinished = finished ? `${finished.investigation_id}:${finished.seq}` : null
  useEffect(() => {
    if (lastFinished === null) return
    for (const key of ["stats", "booths", "investigations", "tickets"]) qc.invalidateQueries({ queryKey: [key] })
  }, [lastFinished, qc])

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Control room"
        meta={
          <>
            <span>PLANT-01, 3 paint lines, 9 booths</span>
            <SyntheticStamp />
          </>
        }
        actions={
          <ToggleGroup
            value={[view]}
            onValueChange={(v: string[]) => v[0] && setView(v[0] as View)}
            variant="outline"
            aria-label="Control room view"
          >
            <ToggleGroupItem value="shift">Shift view</ToggleGroupItem>
            <ToggleGroupItem value="demo">Demo</ToggleGroupItem>
          </ToggleGroup>
        }
      />
      {view === "shift" ? <ShiftView feed={feed.items} connected={feed.connected} /> : <DemoView feed={feed.items} connected={feed.connected} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shift view: what a quality engineer watches during a shift.
// ---------------------------------------------------------------------------

function ShiftView({ feed, connected }: { feed: FeedItem[]; connected: boolean }) {
  const [booth, setBooth] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-8 px-5 py-6 lg:px-8">
      <StatStrip />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-8">
          <BoothFloor selected={booth} onSelect={setBooth} feed={feed} />
          <RecentInvestigations booth={booth} onClear={() => setBooth(null)} />
          <PanelImages />
        </div>
        <LiveFeed items={feed} connected={connected} />
      </div>
    </div>
  )
}

/** Phase 11: send a panel image for the vision model; recent images and the labelling queue. */
function PanelImages() {
  return (
    <Section title="Panel images" aside="The vision model labels each image; unsure ones wait for a person.">
      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <WriteControls><ImageUpload /></WriteControls>
        <ImageGallery />
      </div>
    </Section>
  )
}

function StatStrip() {
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 10_000 })
  if (stats.isError) return <ErrorNote error={stats.error} />
  const s = stats.data
  const tickets = s ? Object.values(s.tickets_by_status).reduce((a, b) => a + b, 0) : 0
  const items = [
    { label: "Inspection events", value: s?.events_total },
    { label: "Investigations", value: s?.investigations_total },
    { label: "Need review", value: s?.awaiting_approval, wait: true, href: "#/review" },
    { label: "Need a label", value: s?.awaiting_label, wait: true },
    { label: "Tickets", value: tickets, href: "#/tickets" },
    { label: "Running now", value: s?.active_runs, run: true },
  ]
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
      {items.map((it) => {
        const hot = (it.wait || it.run) && (it.value ?? 0) > 0
        const body = (
          <>
            <dt className="text-xs text-muted-foreground">{it.label}</dt>
            <dd className={cn("tabular text-2xl font-semibold", hot && it.wait && "text-st-wait", hot && it.run && "text-st-run")}>
              {it.value === undefined ? <Skeleton className="h-8 w-12" /> : <NumberTicker value={it.value} />}
            </dd>
          </>
        )
        return it.href ? (
          <a key={it.label} href={it.href} className={cn("flex flex-col gap-1 bg-background px-4 py-3 transition-colors hover:bg-card", hot && "tape")}>
            {body}
          </a>
        ) : (
          <div key={it.label} className="flex flex-col gap-1 bg-background px-4 py-3">
            {body}
          </div>
        )
      })}
    </dl>
  )
}

function BoothFloor({ selected, onSelect, feed }: { selected: string | null; onSelect: (id: string | null) => void; feed: FeedItem[] }) {
  const booths = useQuery({ queryKey: ["booths"], queryFn: api.booths, refetchInterval: 15_000 })
  const list = useQuery({ queryKey: ["investigations"], queryFn: () => api.investigations(), refetchInterval: 10_000 })
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 10_000 })
  const [dim, setDimState] = useState<Dim>(initialDim)
  const setDim = (v: Dim) => {
    localStorage.setItem(FLOOR_KEY, v)
    setDimState(v)
  }
  if (booths.isError) return <ErrorNote error={booths.error} />
  const lines = new Map<string, Booth[]>()
  for (const b of booths.data ?? []) lines.set(b.production_line, [...(lines.get(b.production_line) ?? []), b])
  return (
    <Section
      title="Booth floor"
      aside={
        <span className="flex items-center gap-3">
          <span className="hidden sm:inline">Latest telemetry per booth. Select a booth to filter investigations.</span>
          {WEBGL && (
            <ToggleGroup
              value={[dim]}
              onValueChange={(v: string[]) => v[0] && setDim(v[0] as Dim)}
              variant="outline"
              size="sm"
              aria-label="Booth floor view"
            >
              <ToggleGroupItem value="2d">2D</ToggleGroupItem>
              <ToggleGroupItem value="3d">3D</ToggleGroupItem>
            </ToggleGroup>
          )}
        </span>
      }
    >
      {dim === "3d" && booths.data ? (
        <>
        <Suspense fallback={<Skeleton className="h-[460px]" />}>
          <PlantFloor3D
            booths={booths.data}
            investigations={list.data ?? []}
            activeRuns={stats.data?.active_runs ?? 0}
            feed={feed}
            selected={selected}
            onSelect={onSelect}
            className="h-[460px]"
          />
        </Suspense>
        <p className="mt-2 text-xs text-muted-foreground">
          Cars are illustrative traffic, not line data. Car models:{" "}
          <a className="underline underline-offset-2" href="https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5">
            Generic passenger car pack
          </a>{" "}
          by Comrade1280,{" "}
          <a className="underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/">
            CC BY 4.0
          </a>
          , modified (glass, lights and wheels removed, rescaled, simplified).
        </p>
        </>
      ) : booths.isPending ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-[118px]" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {[...lines.entries()].map(([line, list]) => (
            <div key={line} className="grid gap-3 sm:grid-cols-[96px_repeat(3,minmax(0,1fr))] sm:items-stretch">
              <div className="flex items-center text-xs font-semibold tracking-wide text-muted-foreground sm:border-r sm:border-dashed sm:border-lane sm:pr-3">
                {line}
              </div>
              {list.map((b) => (
                <BoothZone key={b.booth_id} booth={b} selected={selected === b.booth_id} onClick={() => onSelect(selected === b.booth_id ? null : b.booth_id)} />
              ))}
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

function BoothZone({ booth, selected, onClick }: { booth: Booth; selected: boolean; onClick: () => void }) {
  const t = booth.latest_telemetry
  const waiting = booth.awaiting_approval > 0
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex flex-col gap-2 rounded-sm border bg-card p-3 text-left transition-colors duration-150 hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-ring",
        waiting ? "tape border-st-wait/60" : "border-border",
        selected && "border-foreground/60 bg-accent",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-sm font-semibold">{booth.booth_id}</span>
        <span className="text-xs text-muted-foreground capitalize">{booth.booth_type}</span>
      </div>
      {t ? (
        <dl className="tabular grid grid-cols-1 gap-x-4 gap-y-0.5 text-xs 2xl:grid-cols-2">
          <Reading label="Temp" value={`${t.temperature_c.toFixed(1)} °C`} />
          <Reading label="Humidity" value={`${t.humidity_pct.toFixed(1)} %`} />
          <Reading label="Airflow" value={`${t.airflow_m_s.toFixed(2)} m/s`} />
          <Reading label="Filter dp" value={`${t.filter_dp_pa.toFixed(0)} Pa`} />
        </dl>
      ) : (
        <span className="text-xs text-muted-foreground">No telemetry yet</span>
      )}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{booth.events_total} events</span>
        {waiting && <span className="font-medium text-st-wait">{booth.awaiting_approval} need review</span>}
      </div>
    </button>
  )
}

function Reading({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="whitespace-nowrap">{value}</dd>
    </div>
  )
}

function RecentInvestigations({ booth, onClear }: { booth: string | null; onClear: () => void }) {
  const list = useQuery({ queryKey: ["investigations"], queryFn: () => api.investigations(), refetchInterval: 10_000 })
  if (list.isError) return <ErrorNote error={list.error} />
  const rows = (list.data ?? []).filter((r) => !booth || r.booth_id === booth).slice(0, 12)
  return (
    <Section
      title={booth ? `Investigations at ${booth}` : "Recent investigations"}
      aside={booth ? <button type="button" onClick={onClear} className="underline underline-offset-4 hover:text-foreground">Show all booths</button> : undefined}
    >
      {list.isPending ? (
        <Skeleton className="h-40" />
      ) : rows.length === 0 ? (
        <Empty className="border border-dashed border-border">
          <EmptyHeader>
            <EmptyTitle>No investigations {booth ? `at ${booth}` : "yet"}</EmptyTitle>
            <EmptyDescription>An inspection event starts one. Open the Demo view to run a scenario, or post an event to /api/events.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-sm border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Started</TableHead>
                <TableHead>Booth</TableHead>
                <TableHead>Defect</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow
                  key={r.investigation_id}
                  className="cursor-pointer"
                  onClick={() => navigate({ name: "investigation", id: r.investigation_id })}
                >
                  <TableCell className="tabular text-muted-foreground">
                    <a href={`#/investigations/${r.investigation_id}`} className="hover:text-foreground" onClick={(e) => e.stopPropagation()}>
                      {ago(r.created_at)}
                    </a>
                  </TableCell>
                  <TableCell className="font-mono">{r.booth_id}</TableCell>
                  <TableCell className="capitalize">{words(r.defect_type)}</TableCell>
                  <TableCell>
                    <SeverityBadge severity={r.severity} />
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={r.status} />
                  </TableCell>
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
  interrupt: "paused for review",
  node: "done",
}

function LiveFeed({ items, connected }: { items: FeedItem[]; connected: boolean }) {
  return (
    <Section
      title="Live plant feed"
      aside={
        <span className={cn("flex items-center gap-1", connected ? "text-st-ok" : "text-muted-foreground")}>
          <RadioIcon className="size-3" aria-hidden />
          {connected ? "listening" : "connecting"}
        </span>
      }
    >
      {items.length === 0 ? (
        <p className="rounded-sm border border-dashed border-border px-3 py-6 text-sm text-muted-foreground">
          Steps from every investigation appear here as they happen. Nothing has run since this page opened.
        </p>
      ) : (
        <ol className="flex max-h-[640px] flex-col overflow-y-auto rounded-sm border border-border" aria-live="polite">
          <AnimatePresence initial={false}>
            {items.map((it) => (
              <motion.li
                key={`${it.investigation_id}-${it.seq}`}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="border-b border-border last:border-b-0"
              >
                <a href={`#/investigations/${it.investigation_id}`} className="grid grid-cols-[64px_minmax(0,1fr)] gap-2 px-3 py-1.5 text-xs hover:bg-card">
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

// ---------------------------------------------------------------------------
// Demo view: launch a scripted scenario and jump straight into its live graph.
// ---------------------------------------------------------------------------

/** Mirrors app/services/scenarios.py (the API has no list endpoint). */
const SCENARIOS = [
  {
    name: "booth03_orange_peel",
    title: "Orange peel at BOOTH-03",
    booth: "BOOTH-03",
    story: "Clearcoat booth with rising humidity, falling airflow and overdue nozzle cleaning; the defect keeps coming back.",
    expect: "Action required, waits for review",
  },
  {
    name: "line02_fisheye",
    title: "Fisheye craters on line 02",
    booth: "BOOTH-05",
    story: "Basecoat booth right after a new low-viscosity batch; craters cluster on consecutive bodies.",
    expect: "Monitor only at first; action required once it recurs",
  },
  {
    name: "booth07_dust",
    title: "Dust inclusions at BOOTH-07",
    booth: "BOOTH-07",
    story: "Primer booth with an overdue filter and climbing differential pressure.",
    expect: "Depends on recurrence",
  },
  {
    name: "booth08_minor",
    title: "One minor run at BOOTH-08",
    booth: "BOOTH-08",
    story: "A single low-confidence defect on a healthy booth.",
    expect: "Monitor only, no ticket",
  },
]

function DemoView({ feed, connected }: { feed: FeedItem[]; connected: boolean }) {
  const qc = useQueryClient()
  const run = useMutation({
    mutationFn: api.runScenario,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["stats"] })
      navigate({ name: "investigation", id: res.investigation_id })
    },
  })
  return (
    <div className="grid gap-8 px-5 py-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Demo scenarios" aside="Each run creates a fresh synthetic event and opens its live graph.">
        <ul className="flex flex-col gap-3">
          {SCENARIOS.map((s) => {
            const pending = run.isPending && run.variables === s.name
            return (
              <li key={s.name} className="grid gap-3 rounded-sm border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3 className="font-medium">{s.title}</h3>
                    <span className="font-mono text-xs text-muted-foreground">{s.name}</span>
                  </div>
                  <p className="max-w-[70ch] text-sm text-muted-foreground">{s.story}</p>
                  <p className="text-xs">
                    <span className="text-muted-foreground">Expected: </span>
                    {s.expect}
                  </p>
                </div>
                <WriteControls><Button size="lg" onClick={() => run.mutate(s.name)} disabled={run.isPending}>
                  {pending ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
                  {pending ? "Starting" : "Run scenario"}
                </Button></WriteControls>
              </li>
            )
          })}
        </ul>
        {run.isError && <ErrorNote error={run.error} />}
      </Section>
      <LiveFeed items={feed} connected={connected} />
    </div>
  )
}
