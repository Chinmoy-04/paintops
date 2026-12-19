import type {
  Booth,
  Decision,
  DecisionResponse,
  EventAccepted,
  GraphStructure,
  InvestigationDetail,
  InvestigationSummary,
  KgEntity,
  KgEntityDetail,
  Observability,
  RagSearch,
  Stats,
  Step,
  Ticket,
} from "./types"

export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "http://localhost:8000"

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit, base: string = API_BASE): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${base}${path}`, init)
  } catch {
    throw new ApiError(0, `Cannot reach the PaintOps API at ${base || window.location.origin}. Is uvicorn running?`)
  }
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = (await res.json()) as { detail?: unknown }
      if (typeof body.detail === "string") detail = body.detail
    } catch {
      // not JSON; keep the status text
    }
    throw new ApiError(res.status, detail)
  }
  return (await res.json()) as T
}

export const api = {
  stats: () => request<Stats>("/api/stats"),
  booths: () => request<Booth[]>("/api/booths"),
  graph: () => request<GraphStructure>("/api/graph"),
  investigations: (status?: string) =>
    request<InvestigationSummary[]>(`/api/investigations${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  investigation: (id: string) => request<InvestigationDetail>(`/api/investigations/${id}`),
  steps: (id: string) => request<Step[]>(`/api/investigations/${id}/steps`),
  tickets: () => request<Ticket[]>("/api/tickets"),
  observability: () => request<Observability>("/api/observability"),
  ragSearch: (params: Record<string, string | boolean>) =>
    request<RagSearch>(`/api/rag/search?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`),
  kgEntities: (q: string, kind?: string) =>
    request<KgEntity[]>(`/api/kg/entities?${new URLSearchParams({ q, limit: "500", ...(kind ? { kind } : {}) })}`),
  kgEntity: (id: string, hops: number, defect?: string) =>
    request<KgEntityDetail>(`/api/kg/entities/${encodeURIComponent(id)}?${new URLSearchParams({ hops: String(hops), ...(defect ? { defect } : {}) })}`),
  // Creating work needs the shared key; reads and decisions do not (see lesson 02). The
  // key is not in the browser: this goes to the page's own origin, where nginx (or the
  // Vite dev server) adds it and forwards to the API.
  runScenario: (name: string) => request<EventAccepted>(`/api/scenarios/${name}`, { method: "POST" }, ""),
  decide: (id: string, decision: Decision, reviewer: string, comment: string) =>
    request<DecisionResponse>(`/api/investigations/${id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reviewer, comment: comment || null }),
    }),
}
