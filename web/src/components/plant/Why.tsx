import { useQueries } from "@tanstack/react-query"
import { AlertTriangleIcon } from "lucide-react"
import { Term } from "@/components/Term"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { concludes, readingsOf, strengthOf, type SpecialistName } from "@/lib/case"
import { clean } from "@/lib/format"
import type { InvestigationDetail } from "@/lib/types"

/** The full records of some cases, by id: the lists of the API do not carry the reasons. */
export function useCases(ids: string[]) {
  return useQueries({
    queries: ids.map((id) => ({ queryKey: ["investigation", id], queryFn: () => api.investigation(id), staleTime: 30_000 })),
    combine: (all) => new Map(all.flatMap((q) => (q.data ? [[q.data.investigation_id, q.data] as const] : []))),
  })
}

/** What the specialists found that speaks for a cause, strongest first, in plain words with the readings behind it. */
export function reasonsOf(d: InvestigationDetail) {
  const defect = d.event?.defect_type ?? null
  return d.findings
    .filter((f) => strengthOf(f).level > 0)
    .sort((a, b) => b.confidence - a.confidence)
    .map((f) => {
      const name = f.specialist.replace(/_agent$/, "") as SpecialistName
      return { name, says: concludes(name, f, defect) ?? clean(f.hypothesis), readings: readingsOf(f, defect).filter((r) => r.off) }
    })
}

/** The reasons of one case, each with its readings against normal. */
export function Reasons({ detail }: { detail: InvestigationDetail | undefined }) {
  if (!detail) return <Skeleton className="h-28" />
  const reasons = reasonsOf(detail)
  if (!reasons.length) return <p>No specialist found a clear signal. {clean(detail.suspected_cause)}</p>
  return (
    <ul className="flex flex-col gap-4">
      {reasons.map((r) => (
        <li key={r.name} className="flex flex-col gap-1.5">
          <p className="font-medium text-pretty">{r.says}</p>
          <dl className="flex flex-col gap-1 text-sm">
            {r.readings.map((x) => (
              <div key={x.label} className="grid gap-x-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <AlertTriangleIcon className="size-3.5 shrink-0 text-st-fail" aria-label="outside normal:" />
                  <span>{x.term ? <Term id={x.term}>{x.label}</Term> : x.label}</span>
                </dt>
                <dd className="text-muted-foreground">
                  <span className="tabular text-foreground">{x.value}</span>
                  {x.normal && `, ${x.normal}`}
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  )
}
