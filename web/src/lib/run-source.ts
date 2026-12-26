import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { api } from "./api"
import { useInvestigationStream, type StreamState } from "./sse"
import type { AgentState, Decision, GraphShape, InvestigationDetail, Step, TicketDraftEdit } from "./types"

/** One investigation as the page needs it, whether it comes from the API or from a recording. */
export type RunSource = {
  id: string
  steps: Step[]
  state: StreamState
  detail: InvestigationDetail | undefined
  graph: GraphShape | undefined
  error: unknown
  /** Set for a recording: what the "Agents" tab shows, which otherwise asks the API. */
  recorded: { agent: AgentState } | null
  decide: (d: { decision: Decision; reviewer: string; comment: string; draft?: TicketDraftEdit }) => Promise<void>
  /** After a person's answer: fetch what the resumed run has stored. */
  refresh: () => Promise<void>
}

export function useLiveRun(id: string): RunSource {
  const qc = useQueryClient()
  const graph = useQuery({ queryKey: ["graph"], queryFn: api.graph, staleTime: Infinity })
  const detail = useQuery({ queryKey: ["investigation", id], queryFn: () => api.investigation(id) })
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["investigation", id] })
    for (const key of ["stats", "investigations", "tickets", "booths"]) qc.invalidateQueries({ queryKey: [key] })
  }
  const stream = useInvestigationStream(id, invalidate)
  const refresh = async () => {
    // The endpoint has waited for the short resumed run, so its steps are already stored.
    await stream.catchUp()
    invalidate()
  }
  return {
    id,
    steps: stream.steps,
    state: stream.state,
    detail: detail.data,
    graph: graph.data,
    error: detail.error ?? graph.error,
    recorded: null,
    decide: async ({ decision, reviewer, comment, draft }) => {
      await api.decide(id, decision, reviewer, comment, draft)
      await refresh()
    },
    refresh,
  }
}

type Part = { steps: Step[]; detail: InvestigationDetail; agent: AgentState }
/** web/public/runs/<scenario>.json, written by scripts/record_runs.py. `after` is keyed by the decisions so far. */
type Recording = { scenario: string; graph: GraphShape; start: Part; after: Record<string, Part> }

const load = async (scenario: string): Promise<Recording> => {
  const res = await fetch(`${import.meta.env.BASE_URL}runs/${encodeURIComponent(scenario)}.json`)
  // a server for single-page apps answers with the page itself when the file does not exist
  if (!res.ok || !res.headers.get("content-type")?.includes("json")) throw new Error("There is no recording of this scenario.")
  return res.json()
}

export function useRecordedRun(scenario: string): RunSource {
  const recording = useQuery({ queryKey: ["recording", scenario], queryFn: () => load(scenario), staleTime: Infinity, retry: 0 })
  const [path, setPath] = useState<string[]>([])
  const r = recording.data
  const parts = useMemo(() => (r ? [r.start, ...path.map((_, i) => r.after[path.slice(0, i + 1).join("/")])] : []), [r, path])
  const steps = useMemo(() => parts.flatMap((p) => p.steps), [parts])
  const now = parts.at(-1)
  return {
    id: r?.start.detail.investigation_id ?? "",
    steps,
    state: r ? "idle" : recording.isError ? "error" : "connecting",
    // the photo is stored once, with the start
    detail: now && { ...now.detail, image: r!.start.detail.image },
    graph: r?.graph,
    error: recording.error,
    recorded: now ? { agent: now.agent } : null,
    decide: async ({ decision }) => setPath([...path, decision]),
    refresh: async () => {},
  }
}
