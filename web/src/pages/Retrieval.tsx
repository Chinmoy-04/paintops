import { useQuery } from "@tanstack/react-query"
import { CheckIcon, RotateCcwIcon, SearchIcon, SkipForwardIcon, XIcon } from "lucide-react"
import { useEffect, useMemo, useState, type FormEvent } from "react"
import { ErrorNote, PageHeader } from "@/components/page"
import { SearchFlow, LAST_STAGE, useStages } from "@/components/search/SearchFlow"
import { Term } from "@/components/Term"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Toggle } from "@/components/ui/toggle"
import { api } from "@/lib/api"
import { docTitle } from "@/lib/kg"
import { boothName, COATS, defectName } from "@/lib/plant"
import { href } from "@/lib/router"
import { addedWords, plain } from "@/lib/search"
import type { RagRow, RagSearch } from "@/lib/types"
import { prefersReducedMotion } from "@/lib/webgl"

const DEFECTS = ["orange_peel", "runs_sags", "dust_inclusion", "uneven_coverage", "fisheye_craters", "color_mismatch"]
const TECHNIQUES = [
  { key: "vector", label: "Vectors" },
  { key: "bm25", label: "BM25" },
  { key: "rewrite", label: "Query rewrite" },
  { key: "filters", label: "Filters" },
  { key: "rerank", label: "Reranker" },
  { key: "parent", label: "Parent sections" },
] as const
type Technique = (typeof TECHNIQUES)[number]["key"]
const ALL_ON = Object.fromEntries(TECHNIQUES.map((t) => [t.key, true])) as Record<Technique, boolean>

const selectClass =
  "h-8 rounded-lg border border-input bg-input/30 px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"

const score = (v: number | null | undefined) => (v == null ? "-" : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3))
/** What a visitor without a question of their own sees: the words a real model once sent, which never name the defect. */
const EXAMPLE = { q: "synthetic paint inspection", defect: "orange_peel" }

/** One passage: its words, and its place and score in every list. */
function Passage({ d, id }: { d: RagSearch; id: string }) {
  const lists: [string, RagRow[] | undefined][] = [["BM25", d.bm25], ["Vectors", d.vector], ["Fusion", d.fused], ["Reranker", d.reranked]]
  const row = lists.flatMap(([, rows]) => rows ?? []).find((r) => r.chunk_id === id)
  if (!row) return null
  return (
    <div className="panel grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_18rem]" aria-live="polite">
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className="text-lg font-semibold">{docTitle(row.title, row.doc_id)}</h3>
        <p className="font-mono text-sm text-muted-foreground">{row.chunk_id}</p>
        <p className="max-w-[72ch] whitespace-pre-line">{plain(row.text)}</p>
      </div>
      <table className="self-start text-sm">
        <thead className="text-left text-muted-foreground"><tr><th className="pb-1 font-normal">List</th><th className="pb-1 text-right font-normal">Place</th><th className="pb-1 text-right font-normal">Score</th></tr></thead>
        <tbody>
          {lists.map(([name, rows]) => {
            const i = rows?.findIndex((r) => r.chunk_id === id) ?? -1
            return <tr key={name} className="border-t border-border"><th scope="row" className="py-1.5 text-left font-normal">{name}</th><td className="tabular py-1.5 text-right">{i < 0 ? "not in it" : i + 1}</td><td className="tabular py-1.5 text-right">{i < 0 ? "-" : score(rows![i].score)}</td></tr>
          })}
        </tbody>
      </table>
    </div>
  )
}

function Cited({ d }: { d: RagSearch }) {
  const flags = new Map(d.citation_check.flags.map((f) => [f.doc_id, f.reason]))
  return (
    <ol className="panel divide-y divide-border">
      {d.results.map((r) => {
        const flag = flags.get(r.doc_id)
        return (
          <li key={r.doc_id} className="grid gap-x-8 gap-y-2 p-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <div className="flex flex-col gap-1">
              <h3 className="font-semibold">{docTitle(r.title, r.doc_id)}</h3>
              <p className="text-sm text-muted-foreground"><span className="font-mono">{r.doc_id}</span>, {r.doc_type}</p>
              <p className="flex items-start gap-1.5 text-sm">
                {flag ? <XIcon className="mt-0.5 size-4 shrink-0 text-st-fail" aria-hidden /> : <CheckIcon className="mt-0.5 size-4 shrink-0 text-st-ok" aria-hidden />}
                {flag ? `Removed: ${flag}` : "Quote found in the document"}
              </p>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <blockquote className="max-w-[72ch] whitespace-pre-line">{plain(r.quote ?? r.text)}</blockquote>
              {r.quote && r.text !== r.quote && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">The whole section, as the agent reads it</summary>
                  <p className="mt-2 max-w-[72ch] whitespace-pre-line">{plain(r.text)}</p>
                </details>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** How a search finds the documents a ticket cites: question, two searches, one list, a second reading, a check. */
/** The first search after the server's start loads the search models. Whoever meets it is told so. */
function Waiting() {
  const [long, setLong] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setLong(true), 3000)
    return () => window.clearTimeout(id)
  }, [])
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="min-h-6">{long && "The server is loading its search models. That happens once after it starts and can take half a minute."}</p>
      <Skeleton className="h-[34rem]" />
    </div>
  )
}

export function Retrieval({ investigation }: { investigation?: string }) {
  const booths = useQuery({ queryKey: ["booths"], queryFn: api.booths, staleTime: 60_000 })
  const [query, setQuery] = useState(investigation ? "" : EXAMPLE.q)
  const [defect, setDefect] = useState(investigation ? "" : EXAMPLE.defect)
  const [booth, setBooth] = useState("")
  const [techniques, setTechniques] = useState(ALL_ON)
  const [params, setParams] = useState<Record<string, string | boolean>>(investigation ? { investigation_id: investigation, ...ALL_ON } : { ...EXAMPLE, ...ALL_ON })
  const [selected, setSelected] = useState<string | null>(null)
  const q = useQuery({ queryKey: ["rag", params], queryFn: () => api.ragSearch(params), placeholderData: (p) => p })
  const d = q.data
  const run = useStages(q.isPlaceholderData ? null : d, prefersReducedMotion())
  const words = useMemo(() => (d ? addedWords(d) : []), [d])
  const empty = !investigation && !query.trim() && !defect

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSelected(null)
    const base: Record<string, string | boolean> = investigation ? { investigation_id: investigation } : { ...(defect ? { defect } : {}), ...(booth ? { booth_id: booth } : {}) }
    setParams({ ...base, ...(query ? { q: query } : {}), ...techniques })
  }

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Retrieval"
        meta={
          <p className="max-w-[62ch] text-base">
            {d?.investigation ? (
              <>The search behind <a className="underline underline-offset-4" href={href({ name: "investigation", id: d.investigation.investigation_id })}>{defectName(d.investigation.defect).toLowerCase()} in {boothName(d.investigation.booth_id)}</a>. The agent asked for “{d.investigation.agent_query ?? "nothing"}”.</>
            ) : (
              <>How an agent finds the <Term id="sop">SOP</Term> passages a ticket cites. Follow one from the question to the citation.</>
            )}
          </p>
        }
      />
      <div className="flex flex-col gap-9 px-5 pb-6 lg:px-8">
        <form onSubmit={submit} className="panel flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-sm text-muted-foreground">
              Question
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={investigation ? "Leave empty for the agent's own words" : "What are you looking for?"} />
            </label>
            {!investigation && (
              <>
                <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
                  Defect
                  <select className={selectClass} value={defect} onChange={(e) => setDefect(e.target.value)}>
                    <option value="">Any</option>
                    {DEFECTS.map((x) => <option key={x} value={x}>{defectName(x)}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
                  Booth
                  <select className={selectClass} value={booth} onChange={(e) => setBooth(e.target.value)}>
                    <option value="">Any</option>
                    {booths.data?.map((b) => <option key={b.booth_id} value={b.booth_id}>{boothName(b.booth_id)}, {(COATS[b.booth_type]?.label ?? b.booth_type).toLowerCase()}</option>)}
                  </select>
                </label>
              </>
            )}
            <Button type="submit" disabled={empty || q.isFetching}><SearchIcon data-icon="inline-start" />{q.isFetching ? "Searching" : "Search"}</Button>
          </div>
          <details>
            <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
              Switch parts of the search off to see what each one adds{Object.values(techniques).some((on) => !on) && ` (${Object.values(techniques).filter((on) => !on).length} off)`}
            </summary>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Parts of the search">
              {TECHNIQUES.map((t) => (
                <Toggle key={t.key} variant="outline" pressed={techniques[t.key]} onPressedChange={(on) => setTechniques((prev) => ({ ...prev, [t.key]: on }))}>
                  {techniques[t.key] ? <CheckIcon aria-hidden /> : <XIcon aria-hidden />}
                  {t.label}
                </Toggle>
              ))}
            </div>
          </details>
        </form>

        {q.isError ? (
          <ErrorNote error={q.error} />
        ) : !d ? (
          <Waiting />
        ) : (
          <>
            <section aria-label="The search, step by step" className="flex flex-col gap-6">
              <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <h2 className="text-lg font-semibold">What was searched</h2>
                  <p className="text-base">
                    {words.map((w) => (w.added ? <mark key={w.text} className="rounded-sm bg-paint/15 px-1 py-0.5 text-foreground">{w.text}</mark> : <span key={w.text}> {w.text}</span>))}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {words.some((w) => w.added) && <>The marked words were added by the <Term id="query_rewrite">query rewrite</Term>. </>}
                    <Term id="metadata_filter">Filters</Term> left <span className="tabular">{d.candidates_after_filters}</span> <Term id="passage">passages</Term> to search.
                  </p>
                </div>
                {run.stage < LAST_STAGE ? (
                  <Button variant="outline" onClick={run.skip}><SkipForwardIcon data-icon="inline-start" />Show all</Button>
                ) : (
                  <Button variant="outline" onClick={run.again}><RotateCcwIcon data-icon="inline-start" />Show again</Button>
                )}
              </div>
              <SearchFlow d={d} stage={run.stage} selected={selected} onSelect={setSelected} />
              {selected ? <Passage d={d} id={selected} /> : <p className="text-sm text-muted-foreground">Choose a passage to read it and to see its place in every list.</p>}
            </section>
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">The passages that count</h2>
              <Cited d={d} />
            </section>
            {d.investigation && (
              <section className="flex flex-col gap-3">
                <h2 className="text-lg font-semibold">Cited in this investigation</h2>
                <ul className="flex flex-wrap gap-2 text-sm">
                  {d.investigation.cited.map((c) => (
                    <li key={c.doc_id} className="panel px-3 py-2">
                      {c.title ? docTitle(c.title, c.doc_id) : ""} <span className="font-mono text-muted-foreground">{c.doc_id}</span>
                      {c.via === "knowledge_graph" && <a href={href({ name: "graph", entity: d.investigation!.booth_id })} className="ml-2 underline underline-offset-4">found through the knowledge graph</a>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
