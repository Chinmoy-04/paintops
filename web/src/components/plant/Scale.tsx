import { AlertTriangleIcon } from "lucide-react"
import { Term } from "@/components/Term"
import type { Level } from "@/lib/plant"
import { cn } from "@/lib/utils"

/** A value on its scale: the band is what is normal, the notch the usual value, the marker where it is now. */
export function Scale({ min, max, band, usual, value, off }: { min: number; max: number; band: [number, number]; usual?: number; value: number; off: boolean }) {
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100)).toFixed(1)}%`
  return (
    <span className="relative block h-3" aria-hidden>
      <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-muted">
        <span className="absolute inset-y-0 bg-foreground/25" style={{ left: at(band[0]), right: `calc(100% - ${at(band[1])})` }} />
      </span>
      {usual !== undefined && <span className="absolute inset-y-0 w-px bg-foreground/55" style={{ left: at(usual) }} />}
      <span
        className={cn("absolute top-1/2 h-3.5 w-1.5 -translate-1/2 rounded-full ring-2 ring-card transition-[left] duration-300 ease-sweep motion-reduce:transition-none", off ? "bg-st-fail" : "bg-foreground")}
        style={{ left: at(value) }}
      />
    </span>
  )
}

/** One reading against normal. The scale ends four limits away from the usual value; only the harmful side has a limit. */
function Reading({ l, terms }: { l: Level; terms: boolean }) {
  const reach = Math.abs(l.drift) * 4
  const [min, max] = [l.normal - reach, l.normal + reach]
  const limit = l.normal + l.drift
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_5.25rem] items-center gap-x-3 text-sm">
      <dt className="text-muted-foreground">{terms ? <Term id={l.id}>{l.label}</Term> : l.label}</dt>
      <Scale min={min} max={max} band={l.drift > 0 ? [min, limit] : [limit, max]} usual={l.normal} value={l.value} off={l.isOff} />
      <dd className={cn("tabular flex items-center justify-end gap-1 whitespace-nowrap", l.isOff && "font-semibold text-st-fail")}>
        {l.isOff && <AlertTriangleIcon className="size-3.5" aria-hidden />}
        {l.value.toFixed(l.digits)} {l.unit}
        <span className="sr-only">
          , normally {l.normal.toFixed(l.digits)} {l.unit}
          {l.isOff && ", outside normal"}
        </span>
      </dd>
    </div>
  )
}

export function Readings({ levels, terms = true }: { levels: Level[]; terms?: boolean }) {
  if (!levels.length) return <p className="text-sm text-muted-foreground">This booth has sent no readings yet.</p>
  return (
    <dl className="flex flex-col gap-2">
      {levels.map((l) => (
        <Reading key={l.id} l={l} terms={terms} />
      ))}
    </dl>
  )
}

/** What the marks on a scale mean, said once for each group of scales. */
export function ScaleKey() {
  return (
    <p className="text-sm text-muted-foreground">
      The grey band is normal, the thin line the usual value. The limits are <Term id="synthetic">synthetic</Term> demo values.
    </p>
  )
}
