import { useEffect, useRef, useState } from "react"
import { API_BASE, api } from "./api"
import type { FeedItem, Step, StepKind } from "./types"

const STEP_KINDS: StepKind[] = [
  "run_started",
  "node",
  "tool_call",
  "tool_result",
  "interrupt",
  "run_finished",
  "run_failed",
]

export type StreamState = "connecting" | "live" | "idle" | "error"

/**
 * Steps of one investigation: stored ones replayed by the stream, then live ones.
 *
 * The server names each SSE event after the step kind, so `onmessage` (which only
 * sees unnamed events) would miss them: we listen for each kind. The stream ends
 * with an `end` event when no run is in progress; we close it there, because
 * EventSource would otherwise reconnect forever. A reviewer decision waits for its
 * short resumed run, so after one `catchUp()` fetches the new stored steps.
 */
export function useInvestigationStream(id: string, onEnd?: () => void) {
  const [steps, setSteps] = useState<Step[]>([])
  const [state, setState] = useState<StreamState>("connecting")
  const lastSeq = useRef(0)
  const onEndRef = useRef(onEnd)
  useEffect(() => {
    onEndRef.current = onEnd
  })

  // The page is keyed by investigation id, so a new id mounts a fresh hook.
  useEffect(() => {
    const source = new EventSource(`${API_BASE}/api/investigations/${id}/stream?after_seq=${lastSeq.current}`)
    const onStep = (event: MessageEvent<string>) => {
      const step = JSON.parse(event.data) as Step
      if (step.seq <= lastSeq.current) return // replay overlap
      lastSeq.current = step.seq
      setState("live")
      setSteps((prev) => [...prev, step])
    }
    for (const kind of STEP_KINDS) source.addEventListener(kind, onStep as EventListener)
    source.addEventListener("end", () => {
      source.close()
      setState("idle")
      onEndRef.current?.()
    })
    source.onerror = () => {
      // The browser retries by itself; show it unless we already closed.
      if (source.readyState === EventSource.CLOSED) setState("error")
    }
    return () => source.close()
  }, [id])

  /** Fetch steps stored since the last one we saw (after a decision's short run). */
  const catchUp = async () => {
    const fresh = await api.steps(id)
    const newer = fresh.filter((s) => s.seq > lastSeq.current)
    if (newer.length) {
      lastSeq.current = newer[newer.length - 1].seq
      setSteps((prev) => [...prev, ...newer])
    }
  }

  return { steps, state, catchUp }
}

/** The plant-wide live feed (top-level steps of every investigation, no replay). */
export function usePlantFeed(limit = 40) {
  const [items, setItems] = useState<FeedItem[]>([])
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    const source = new EventSource(`${API_BASE}/api/events/stream`)
    source.onopen = () => setConnected(true)
    source.onerror = () => setConnected(false)
    const onItem = (event: MessageEvent<string>) => {
      const item = JSON.parse(event.data) as FeedItem
      setItems((prev) => [item, ...prev].slice(0, limit))
    }
    for (const kind of STEP_KINDS) source.addEventListener(kind, onItem as EventListener)
    return () => source.close()
  }, [limit])
  return { items, connected }
}
