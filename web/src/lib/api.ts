import type {
  Booth,
  Decision,
  DecisionResponse,
  EventAccepted,
  GraphStructure,
  InvestigationDetail,
  InvestigationSummary,
  Stats,
  Step,
  Ticket,
} from "./types"

export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "http://localhost:8000"
const API_KEY = (import.meta.env.VITE_PAINTOPS_KEY as string | undefined) ?? "paintops-dev-key"

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, init)
  } catch {
    throw new ApiError(0, `Cannot reach the PaintOps API at ${API_BASE}. Is uvicorn running?`)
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
  // Creating work needs the shared key; reads and decisions do not (see lesson 02).
  runScenario: (name: string) =>
    request<EventAccepted>(`/api/scenarios/${name}`, { method: "POST", headers: { "X-PaintOps-Key": API_KEY } }),
  decide: (id: string, decision: Decision, reviewer: string, comment: string) =>
    request<DecisionResponse>(`/api/investigations/${id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reviewer, comment: comment || null }),
    }),
}
