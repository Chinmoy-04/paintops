import { useSyncExternalStore } from "react"

// Home's loading screen: the opening stands alone, its drawing fills in as the 3D world gets ready behind it, and the page
// can be scrolled once the world is there. Only for a visit that starts at the top of Home: whoever reloads in the middle of
// the story, or opens another page, is let in at once.

export type Load = { up: boolean; share: number; stage: string }

const param = new URLSearchParams(window.location.search)
const top = /^(#\/?)?$/.test(window.location.hash)
const reloaded = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload"
const inside = reloaded && Number(sessionStorage.getItem("paintops-story")) > 0.1
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches

let load: Load = { up: top && !inside && !calm && param.get("tier") !== "still", share: 0, stage: "Fetching the plant" }
const listeners = new Set<() => void>()
const set = (next: Load) => {
  load = next
  document.documentElement.toggleAttribute("data-loading", load.up)
  for (const l of listeners) l()
}
set(load)

/** The parts of the wait, with their share of it (from how long they take): the files, building, preparing the shaders. */
const STAGES = { fetch: ["Fetching the plant", 0, 0.25], build: ["Building the booth", 0.25, 0.4], light: ["Setting up the light", 0.4, 1] } as const

export function report(stage: keyof typeof STAGES, share: number) {
  const [name, from, to] = STAGES[stage]
  const total = from + (to - from) * share
  if (load.up && total >= load.share) set({ up: true, share: total, stage: name })
}
/** The world is ready, cannot run here, or the reader does not want to wait. */
export const letIn = () => load.up && set({ ...load, up: false, share: 1 })

export const useLoading = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    () => load,
  )
