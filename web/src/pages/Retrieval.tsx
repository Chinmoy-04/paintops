import { useQuery } from "@tanstack/react-query"
import { CheckIcon, FileTextIcon, SearchCheckIcon, XIcon } from "lucide-react"
import { useState, type FormEvent } from "react"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { SyntheticStamp } from "@/components/status"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Toggle } from "@/components/ui/toggle"
import { api } from "@/lib/api"
import { words } from "@/lib/format"
import type { RagRow, RagSearch } from "@/lib/types"
import { cn } from "@/lib/utils"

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

const score = (v: number | null) => (v == null ? "-" : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3))

/** One stage of the pipeline as a ranked list; documents that end up cited are marked. */
function Stage({ title, note, rows, cited, empty }: { title: string; note: string; rows?: RagRow[]; cited: Set<string>; empty?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-sm border border-border bg-card p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <span className="text-xs text-muted-foreground">{note}</span>
      </div>
      {!rows ? (
        <p className="text-xs text-muted-foreground">{empty ?? "Off"}</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No candidates</p>
      ) : (
        <ol className="flex flex-col">
          {rows.slice(0, 8).map((r, i) => (
            <li
              key={r.chunk_id}
              title={r.text}
              className={cn("grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-2 border-l-2 py-1 pl-2 text-xs", cited.has(r.doc_id) ? "border-st-ok" : "border-transparent")}
            >
              <span className="tabular text-muted-foreground">{i + 1}</span>
              <span className="min-w-0">
                <span className="font-mono">{r.doc_id}</span>
                <span className="block truncate text-muted-foreground">{r.text.split("\n")[0]}</span>
              </span>
              <span className="tabular text-muted-foreground">{score(r.score)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function Results({ d }: { d: RagSearch }) {
  const flags = new Map(d.citation_check.flags.map((f) => [f.doc_id, f.reason]))
  return (
    <ol className="flex flex-col gap-3">
      {d.results.map((r, i) => {
        const flag = flags.get(r.doc_id)
        const extra = r.quote && r.text !== r.quote ? r.text.replace(r.quote, "").trim() : ""
        return (
          <li key={r.doc_id} className="flex flex-col gap-2 rounded-sm border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="tabular text-muted-foreground">{i + 1}</span>
              <span className="font-mono">{r.doc_id}</span>
              <span className="font-medium">{r.title.replace(`${r.doc_id} — `, "")}</span>
              <span className="rounded-sm border border-border px-1.5 text-xs text-muted-foreground">{r.doc_type}</span>
              <span className="ml-auto">
                {flag ? (
                  <span className="inline-flex h-5 items-center gap-1 rounded-sm border border-st-fail/40 bg-st-fail/10 px-1.5 text-xs font-medium text-st-fail">
                    <XIcon className="size-3" aria-hidden />
                    Removed: {flag}
                  </span>
                ) : (
                  <span className="inline-flex h-5 items-center gap-1 rounded-sm border border-st-ok/40 bg-st-ok/10 px-1.5 text-xs font-medium text-st-ok">
                    <CheckIcon className="size-3" aria-hidden />
                    Citation supported
                  </span>
                )}
              </span>
            </div>
            <blockquote className="border-l-2 border-st-ok pl-3 text-sm whitespace-pre-line">{r.quote ?? r.text}</blockquote>
            {extra && (
              <details className="text-sm text-muted-foreground">
                <summary className="cursor-pointer text-xs">Parent section (what the agent reads)</summary>
                <p className="mt-2 whitespace-pre-line">{r.text}</p>
              </details>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** The retrieval inspector: query → candidates → fused → reranked → cited, for one search. */
export function Retrieval({ investigation }: { investigation?: string }) {
  const booths = useQuery({ queryKey: ["booths"], queryFn: api.booths, staleTime: 60_000 })
  const [query, setQuery] = useState("")
  const [defect, setDefect] = useState("orange_peel")
  const [booth, setBooth] = useState("")
  const [techniques, setTechniques] = useState(ALL_ON)
  const [params, setParams] = useState<Record<string, string | boolean> | null>(
    investigation ? { investigation_id: investigation, ...ALL_ON } : null,
  )
  const q = useQuery({ queryKey: ["rag", params], queryFn: () => api.ragSearch(params!), enabled: params !== null })
  const d = q.data

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const base: Record<string, string | boolean> = investigation
      ? { investigation_id: investigation }
      : { defect, ...(booth ? { booth_id: booth } : {}) }
    setParams({ ...base, ...(query ? { q: query } : {}), ...techniques })
  }
  const cited = new Set(d?.citation_check.kept ?? [])

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Retrieval inspector"
        meta={
          <>
            <span>Every stage of one SOP search, as the process agent runs it.</span>
            <SyntheticStamp />
          </>
        }
      />
      <div className="flex flex-col gap-8 px-5 py-6 lg:px-8">
        <form onSubmit={submit} className="flex flex-col gap-3">
          {investigation && d?.investigation && (
            <p className="text-sm text-muted-foreground">
              Replaying investigation{" "}
              <a href={`#/investigations/${investigation}`} className="font-mono text-foreground hover:underline">
                {investigation}
              </a>
              : {words(d.investigation.defect)} at {d.investigation.booth_id}. The agent searched{" "}
              <span className="font-mono text-foreground">"{d.investigation.agent_query ?? "nothing"}"</span>.
            </p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs text-muted-foreground">
              Query
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={investigation ? "The agent's query" : "e.g. synthetic paint inspection"}
              />
            </label>
            {!investigation && (
              <>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Defect
                  <select className={selectClass} value={defect} onChange={(e) => setDefect(e.target.value)}>
                    <option value="">Any</option>
                    {DEFECTS.map((x) => (
                      <option key={x} value={x}>
                        {words(x)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Booth
                  <select className={selectClass} value={booth} onChange={(e) => setBooth(e.target.value)}>
                    <option value="">Any</option>
                    {booths.data?.map((b) => (
                      <option key={b.booth_id} value={b.booth_id}>
                        {b.booth_id} ({b.booth_type})
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <Button type="submit">
              <SearchCheckIcon data-icon="inline-start" />
              Search
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Techniques">
            {TECHNIQUES.map((t) => (
              <Toggle
                key={t.key}
                size="sm"
                variant="outline"
                pressed={techniques[t.key]}
                onPressedChange={(on) => setTechniques((prev) => ({ ...prev, [t.key]: on }))}
              >
                {techniques[t.key] ? <CheckIcon aria-hidden /> : <XIcon aria-hidden />}
                {t.label}
              </Toggle>
            ))}
          </div>
        </form>

        {q.isError ? (
          <ErrorNote error={q.error} />
        ) : !params ? (
          <Empty className="border border-dashed border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileTextIcon />
              </EmptyMedia>
              <EmptyTitle>Run a search</EmptyTitle>
              <EmptyDescription>
                Try the query the real model sent in Phase 7, "synthetic paint inspection", with Vectors only and then with everything on. Or open
                an investigation and follow its Retrieval link.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : !d ? (
          <Skeleton className="h-96" />
        ) : (
          <>
            <Section title="Searched query" aside={`${d.candidates_after_filters} chunks after filters`}>
              <p className="rounded-sm border border-border bg-card px-3 py-2 font-mono text-sm">{d.searched_query || "(empty)"}</p>
              <p className="text-xs text-muted-foreground">
                Filters: defect {d.filters.defect ? words(d.filters.defect) : "none"}, booth type {d.filters.booth_type ?? "none"}.
              </p>
            </Section>
            <Section title="Pipeline" aside="Green bar: the document is cited. Hover a row for its text.">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Stage title="BM25" note="keywords" rows={d.bm25} cited={cited} />
                <Stage title="Vectors" note="cosine" rows={d.vector} cited={cited} empty={d.vector_error ?? "Off"} />
                <Stage title="Fused" note="reciprocal rank" rows={d.fused} cited={cited} />
                <Stage title="Reranked" note="cross-encoder" rows={d.reranked} cited={cited} empty={d.rerank_error ?? "Off"} />
              </div>
            </Section>
            <Section title="Cited" aside="One per document, checked against the corpus and the defect.">
              <Results d={d} />
            </Section>
            {d.investigation && (
              <Section title="Cited in this investigation" aside="Stored with the analysis, after the citation check.">
                <ul className="flex flex-wrap gap-2">
                  {d.investigation.cited.map((c) => (
                    <li key={c.doc_id} className="rounded-sm border border-border px-2 py-1 text-sm">
                      <span className="font-mono">{c.doc_id}</span>
                      {c.via === "knowledge_graph" && (
                        <a href={`#/graph/${d.investigation!.booth_id}`} className="ml-2 text-xs text-muted-foreground hover:underline">
                          via the knowledge graph
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
