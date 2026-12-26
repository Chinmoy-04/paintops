import type { RagRow, RagSearch } from "./types"

// One search as the route each passage takes through it. The API sends every stage at once; the page shows them in order.

export const FLOW = ["bm25", "vector", "fused", "reranked", "cited"] as const
export type FlowStage = (typeof FLOW)[number]
export type FlowRow = { id: string; doc: string; title: string; text: string; score: number | null; place: number }
export type FlowLink = { from: FlowStage; to: FlowStage; id: string; cited: boolean }

/** How many places of each list are drawn; a cited passage from further down is added with its real place. */
export const SHOWN: Record<FlowStage, number> = { bm25: 6, vector: 6, fused: 12, reranked: 12, cited: 10 }

const rowsOf = (rows: RagRow[] | undefined, n: number, always: Set<string>): FlowRow[] =>
  (rows ?? []).map((r, i) => ({ id: r.chunk_id, doc: r.doc_id, title: r.title, text: r.text, score: r.score, place: i + 1 })).filter((r) => r.place <= n || always.has(r.id))

export function flowOf(d: RagSearch): { lists: Record<FlowStage, FlowRow[]>; links: FlowLink[]; cited: Set<string> } {
  const kept = new Set(d.citation_check.kept)
  const results = d.results.filter((r) => kept.has(r.doc_id))
  const cited = new Set(results.map((r) => r.chunk_id))
  const lists = {
    bm25: rowsOf(d.bm25, SHOWN.bm25, cited),
    vector: rowsOf(d.vector, SHOWN.vector, cited),
    fused: rowsOf(d.fused, SHOWN.fused, cited),
    reranked: rowsOf(d.reranked, SHOWN.reranked, cited),
    cited: rowsOf(results, SHOWN.cited, cited),
  }
  const links: FlowLink[] = []
  const join = (from: FlowStage, to: FlowStage) => {
    const there = new Set(lists[to].map((r) => r.id))
    for (const r of lists[from]) if (there.has(r.id)) links.push({ from, to, id: r.id, cited: cited.has(r.id) })
  }
  join("bm25", "fused")
  join("vector", "fused")
  // without the reranker the fused list goes straight to the citations
  if (d.reranked) {
    join("fused", "reranked")
    join("reranked", "cited")
  } else join("fused", "cited")
  return { lists, links, cited }
}

/** A passage without its Markdown marks, for one line of a list. */
export const plain = (text: string) =>
  text.split("\n").map((l) => l.replace(/^[#>\-\s|]+|[|\s]+$/g, "").replace(/[*`]/g, "").replace(/\s*\|\s*/g, " | ")).filter((l) => l && !/^[-| ]+$/.test(l)).join("\n")

/** The words the rewrite added to the question. */
export function addedWords(d: Pick<RagSearch, "query" | "searched_query">): { text: string; added: boolean }[] {
  const q = d.query.trim()
  if (!q || !d.searched_query.endsWith(q)) return [{ text: d.searched_query, added: d.searched_query !== q }]
  const before = d.searched_query.slice(0, d.searched_query.length - q.length).trim()
  return [...(before ? [{ text: before, added: true }] : []), { text: q, added: false }]
}
