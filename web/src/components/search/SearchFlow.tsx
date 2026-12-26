import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Term } from "@/components/Term"
import type { TermId } from "@/content/terms"
import { docTitle } from "@/lib/kg"
import { flowOf, plain, type FlowStage } from "@/lib/search"
import type { RagSearch } from "@/lib/types"
import { cn } from "@/lib/utils"

const HEAD: Record<FlowStage, { term: TermId | null; title: string; does: string; at: number }> = {
  bm25: { term: "bm25", title: "BM25", does: "Same words", at: 1 },
  vector: { term: "vectors", title: "Vectors", does: "Same meaning", at: 1 },
  fused: { term: "fusion", title: "Fusion", does: "Both lists joined", at: 2 },
  reranked: { term: "reranker", title: "Reranker", does: "Best 12 read again", at: 3 },
  cited: { term: "citation_check", title: "Cited", does: "One for each document", at: 4 },
}
export const LAST_STAGE = 4
const firstWords = (text: string) => plain(text).split("\n")[0].replace(/^(SOP|TSG|INC)-PAINT-\d+\s*—\s*/, "")

/** The passages in every list of the search, and the route each one takes to the citations. */
export function SearchFlow({ d, stage, selected, onSelect }: { d: RagSearch; stage: number; selected: string | null; onSelect: (id: string | null) => void }) {
  const { lists, links, cited } = useMemo(() => flowOf(d), [d])
  const root = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<string[]>([])
  const [over, setOver] = useState<string | null>(null)
  const hot = over ?? selected

  useLayoutEffect(() => {
    const el = root.current!
    const measure = () => {
      const base = el.getBoundingClientRect()
      const box = new Map([...el.querySelectorAll<HTMLElement>("[data-row]")].map((r) => [r.dataset.row!, r.getBoundingClientRect()]))
      setPaths(links.map((l) => {
        const [a, b] = [box.get(`${l.from}|${l.id}`), box.get(`${l.to}|${l.id}`)]
        if (!a || !b) return ""
        const [x1, y1, x2, y2] = [a.right - base.left, a.top + a.height / 2 - base.top, b.left - base.left, b.top + b.height / 2 - base.top]
        const bend = (x2 - x1) * 0.5
        return `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`
      }))
    }
    measure()
    const size = new ResizeObserver(measure)
    size.observe(el)
    return () => size.disconnect()
  }, [links])

  const list = (id: FlowStage, off?: string) => {
    const h = HEAD[id]
    const on = stage >= h.at
    return (
      <section key={id} aria-label={h.title} className={cn("flex min-w-0 flex-col gap-2 transition-opacity duration-300", !on && "opacity-0")}>
        <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="text-base font-semibold">{h.term ? <Term id={h.term}>{h.title}</Term> : h.title}</span>
          <span className="text-muted-foreground">{h.does}</span>
        </h3>
        {off || !lists[id].length ? (
          <p className="text-sm text-muted-foreground">{off ?? "Nothing found."}</p>
        ) : (
          <ol className="flex flex-col gap-1">
            {lists[id].map((r, i) => (
              <li key={r.id} style={{ animationDelay: `${i * 35}ms` }} className={cn(on && "flow-row")}>
                <button
                  type="button"
                  data-row={`${id}|${r.id}`}
                  aria-pressed={selected === r.id}
                  aria-label={`${r.place}. ${docTitle(r.title, r.doc)}, passage ${r.id}${cited.has(r.id) ? ", cited" : ""}`}
                  onClick={() => onSelect(selected === r.id ? null : r.id)}
                  onPointerEnter={() => setOver(r.id)}
                  onPointerLeave={() => setOver(null)}
                  className={cn(
                    "grid h-8 w-full grid-cols-[1.1rem_auto_minmax(0,1fr)] items-center gap-2 rounded-md border px-2 text-left text-sm transition-[background-color,border-color,opacity] duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/60",
                    cited.has(r.id) ? "border-paint/45 bg-card font-medium" : "border-transparent bg-card/60 text-muted-foreground",
                    hot === r.id && "border-foreground bg-card text-foreground",
                  )}
                >
                  <span className="tabular text-muted-foreground">{r.place}</span>
                  <span className="font-mono text-[0.8125rem]">{r.doc.replace("-PAINT", "")}</span>
                  <span className="truncate">{id === "cited" ? docTitle(r.title, r.doc) : firstWords(r.text)}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
    )
  }

  return (
    <div ref={root} className="relative grid gap-x-14 gap-y-7 md:grid-cols-2 xl:grid-cols-4">
      <svg className="pointer-events-none absolute inset-0 hidden size-full xl:block" aria-hidden>
        {links.map((l, i) => (
          <path
            key={`${l.from}|${l.to}|${l.id}`}
            d={paths[i]}
            pathLength={1}
            className="flow-link"
            data-on={stage >= HEAD[l.to].at || undefined}
            data-cited={l.cited || undefined}
            data-hot={hot === l.id || undefined}
            data-dim={(hot !== null && hot !== l.id) || undefined}
          />
        ))}
      </svg>
      <div className="flex min-w-0 flex-col gap-6">
        {list("bm25", d.bm25 ? undefined : "Switched off.")}
        {list("vector", d.vector ? undefined : d.vector_error ? "Not available now; BM25 answers alone." : "Switched off.")}
      </div>
      {list("fused")}
      {list("reranked", d.reranked ? undefined : d.rerank_error ? "Not available now; the fused order counts." : "Switched off; the fused order counts.")}
      {list("cited")}
    </div>
  )
}

/** Shows the stages one after the other. The search itself has already finished. */
export function useStages(key: unknown, still: boolean) {
  const [state, setState] = useState({ key, stage: still ? LAST_STAGE : 0 })
  const stage = state.key === key ? state.stage : still ? LAST_STAGE : 0
  useEffect(() => {
    if (!key || stage >= LAST_STAGE) return
    const id = window.setTimeout(() => setState({ key, stage: stage + 1 }), stage === 0 ? 500 : 900)
    return () => window.clearTimeout(id)
  }, [key, stage])
  return { stage, skip: () => setState({ key, stage: LAST_STAGE }), again: () => setState({ key, stage: 0 }) }
}
