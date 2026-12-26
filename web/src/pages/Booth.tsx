import { useQuery } from "@tanstack/react-query"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, OctagonXIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ErrorNote } from "@/components/page"
import { BoothSign } from "@/components/plant/BoothSign"
import { Readings, Scale, ScaleKey } from "@/components/plant/Scale"
import { Term } from "@/components/Term"
import { buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Slider } from "@/components/ui/slider"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import { when } from "@/lib/format"
import { boothName, boothState, COATS, levelsOf, lineName, sayAir } from "@/lib/plant"
import type { Booth as BoothInfo } from "@/lib/types"
import { cn } from "@/lib/utils"
import { CaseLinks, newestAt } from "@/pages/ControlRoom"
import type { BoothView } from "@/world/stations"
import { setWorld, world } from "@/world/store"
import { P, PERIMETER, readouts } from "../../sims/booth/kin.js"

const VIEWS: [BoothView, string][] = [["front", "Front"], ["side", "Side"], ["guns", "Spray guns"], ["above", "From above"]]

/** One booth from close up: the picture runs at the line speed you choose, and the numbers follow from the same maths. */
export function Booth({ id }: { id: string }) {
  const booths = useQuery({ queryKey: ["booths"], queryFn: api.booths, refetchInterval: 15_000 })
  const cases = useQuery({ queryKey: ["investigations"], queryFn: () => api.investigations(), refetchInterval: 10_000 })
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 10_000 })
  const [speed, setSpeed] = useState(P.nominal)
  const [view, setView] = useState<BoothView>("front")
  const [turn, setTurn] = useState({ x: 0, y: 0 })
  const all = booths.data ?? []
  const at = all.findIndex((b) => b.booth_id === id)
  const booth: BoothInfo | undefined = all[at]
  const coat = booth?.booth_type ?? "clear"

  useEffect(() => setWorld({ close: { id, coat, speed, view, turn }, busy: true }), [id, coat, speed, view, turn])
  useEffect(() => () => setWorld({ busy: false }), [])

  const mine = newestAt(cases.data ?? [], id)
  const state = booth && boothState(booth, cases.data ?? [], stats.data?.active_runs ?? 0)
  return (
    <div className="grid gap-x-8 gap-y-6 px-5 pt-8 pb-4 lg:min-h-[calc(100dvh-9rem)] lg:grid-cols-[minmax(0,1fr)_24rem] lg:px-8">
      <div className="flex min-w-0 flex-col gap-4 max-lg:min-h-[58svh]">
        <a href="#/control" className="flex min-h-8 items-center gap-1.5 self-start text-sm underline-offset-4 hover:underline pointer-coarse:min-h-11">
          <ArrowLeftIcon className="size-4" aria-hidden />
          Control room
        </a>
        <div className="flex flex-col gap-2">
          <h1 className="display text-[clamp(1.9rem,3.1vw,2.9rem)] text-paint">{boothName(id)}</h1>
          {booth && state && (
            <p className="flex items-center gap-2">
              <BoothSign state={state} />
              <span>
                <Term id={COATS[coat]?.term ?? "clearcoat"} />, {lineName(booth.production_line)}. {sayAir(booth) ?? "The air is normal."}
              </span>
            </p>
          )}
        </div>
        <Turn onTurn={(dx, dy) => setTurn((t) => ({ x: Math.max(-1.2, Math.min(1.2, t.x + dx)), y: Math.max(-0.5, Math.min(1, t.y + dy)) }))} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <ToggleGroup
            value={[view]}
            onValueChange={(v: string[]) => {
              if (!v[0]) return
              setView(v[0] as BoothView)
              setTurn({ x: 0, y: 0 })
            }}
            variant="outline"
            aria-label="Where you look from"
            className="layer-names flex-wrap"
          >
            {VIEWS.map(([v, label]) => (
              <ToggleGroupItem key={v} value={v}>{label}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          <nav aria-label="Other booths" className="ml-auto flex gap-1">
            {[all[at - 1], all[at + 1]].map((b, i) => b && (
              <a key={b.booth_id} href={`#/booths/${b.booth_id}`} className={buttonVariants({ variant: "outline" })}>
                {i === 0 && <ArrowLeftIcon data-icon="inline-start" />}
                {boothName(b.booth_id)}
                {i === 1 && <ArrowRightIcon data-icon="inline-end" />}
              </a>
            ))}
          </nav>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <Speed speed={speed} coat={coat} onSpeed={setSpeed} />
        <section aria-labelledby="air" className="panel">
          <div className="flex items-baseline justify-between gap-3 px-4 pt-3.5 pb-3">
            <h2 id="air" className="text-lg font-semibold">The booth's air</h2>
            {booth?.latest_telemetry && <span className="text-sm text-muted-foreground">{when(booth.latest_telemetry.ts)}</span>}
          </div>
          <div className="flex flex-col gap-3 border-t border-border px-4 py-3.5">
            {booths.isError ? <ErrorNote error={booths.error} /> : booths.isPending ? <Skeleton className="h-24" /> : booth ? <><Readings levels={levelsOf(booth.latest_telemetry)} /><ScaleKey /></> : <p className="text-sm">There is no booth called {id}.</p>}
          </div>
        </section>
        <section aria-labelledby="cases" className="panel">
          <h2 id="cases" className="px-4 pt-3.5 pb-3 text-lg font-semibold">Cases here</h2>
          {cases.isError ? <div className="p-4 pt-0"><ErrorNote error={cases.error} /></div> : <CaseLinks cases={mine.slice(0, 4)} />}
        </section>
      </div>
    </div>
  )
}

/** The free part of the picture: drag it to look round the car. The four views do the same with a button. */
function Turn({ onTurn }: { onTurn: (dx: number, dy: number) => void }) {
  const from = useRef<{ x: number; y: number } | null>(null)
  const end = () => void (from.current = null)
  return (
    <div
      className="min-h-40 flex-1 cursor-grab touch-pan-y select-none active:cursor-grabbing"
      aria-hidden
      onPointerDown={(e) => {
        from.current = { x: e.clientX, y: e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!from.current || !world.live) return
        onTurn((e.clientX - from.current.x) * 0.004, (e.clientY - from.current.y) * 0.003)
        from.current = { x: e.clientX, y: e.clientY }
      }}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}

const FILM = { ok: "Within the target", thin: "Too thin: less gloss and protection", heavy: "Too thick: the paint can run" }

function Speed({ speed, coat, onSpeed }: { speed: number; coat: string; onSpeed: (v: number) => void }) {
  const r = readouts(speed, coat)
  const [lo, hi] = r.spec
  const ok = r.filmState === "ok"
  const rows: [React.ReactNode, string][] = [
    ["Cars per hour", r.bodiesPerHour.toFixed(0)],
    ["Time in the booth", `${r.dwell.toFixed(0)} s`],
    ["Gun speed", `${r.u.toFixed(2)} of ${P.gunMax} m/s`],
    [<Term id="pass_overlap" />, `${Math.round(r.overlap * 100)} %`],
  ]
  return (
    <section aria-labelledby="speed" className="panel">
      <div className="flex flex-col gap-3 px-4 pt-3.5 pb-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="speed" className="text-lg font-semibold">
            <Term id="line_speed" />
          </h2>
          <output className="tabular text-lg font-semibold">{speed.toFixed(1)} m/min</output>
        </div>
        <Slider value={[speed]} min={P.speedRange[0]} max={P.speedRange[1]} step={0.1} aria-label="Line speed in metres per minute" className="[&_[data-slot=slider-range]]:bg-foreground/60 [&_[data-slot=slider-thumb]]:size-4" onValueChange={(v) => onSpeed(Array.isArray(v) ? v[0] : (v as number))} />
        <p className="flex justify-between text-sm text-muted-foreground">
          <span>slow</span>
          <button type="button" onClick={() => onSpeed(P.nominal)} className="underline underline-offset-4 hover:text-foreground">usual: {P.nominal}</button>
          <span>fast</span>
        </p>
      </div>
      <div className="flex flex-col gap-2 border-t border-border px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-medium"><Term id="film_build" /></h3>
          <span className="tabular font-semibold">{r.film.toFixed(0)} µm</span>
        </div>
        <Scale min={0} max={hi * 2} band={[lo, hi]} value={r.film} off={!ok} />
        <p className={cn("flex items-center gap-1.5 text-sm", ok ? "text-st-ok" : "text-st-fail")} aria-live="polite">
          {ok ? <CheckIcon className="size-4" aria-hidden /> : <OctagonXIcon className="size-4" aria-hidden />}
          {FILM[r.filmState]} ({lo} to {hi} µm)
        </p>
      </div>
      <dl className="flex flex-col gap-1 border-t border-border px-4 py-3.5 text-sm">
        {rows.map(([label, value], i) => (
          <div key={i} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular">{value}</dd>
          </div>
        ))}
        {r.limited && <p className="pt-1 text-st-fail">The guns are at their top speed. Their passes overlap too little, so stripes can show.</p>}
      </dl>
      <details className="border-t border-border px-4 py-3 text-sm">
        <summary className="cursor-pointer">How this is worked out</summary>
        <p className="pt-2 text-muted-foreground">
          {P.guns} guns × {r.flow.toFixed(0)} cc/min × {P.solids * 100} % solids × {P.te * 100} % that lands on the car, spread over {speed.toFixed(1)} m/min × {PERIMETER.toFixed(1)} m of body.
          The booth is synthetic: the slider changes this picture only, never the plant's data.
        </p>
      </details>
    </section>
  )
}
