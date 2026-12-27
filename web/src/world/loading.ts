import { useSyncExternalStore } from "react"
import { asset } from "@/lib/asset"
import { currentLook } from "@/lib/look"

// Home's loading screen (components/site/Loading.tsx): a car is painted as the 3D world gets ready behind it, then drives off
// and the page can be used. Only for a visit that starts at the top of Home: whoever reloads in the middle of
// the story, or opens another page, is let in at once.

/** up: the reader waits. gone: the screen has left as well. */
export type Load = { up: boolean; gone: boolean; share: number; stage: string }

const param = new URLSearchParams(window.location.search)
const top = /^(#\/?)?$/.test(window.location.hash)
const reloaded = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload"
const inside = reloaded && Number(sessionStorage.getItem("paintops-story")) > 0.1
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches

const wanted = top && !inside && !calm && param.get("tier") !== "still"
let load: Load = { up: wanted, gone: !wanted, share: 0, stage: "Fetching the plant" }
const listeners = new Set<() => void>()
const set = (next: Load) => {
  load = next
  document.documentElement.toggleAttribute("data-loading", load.up)
  for (const l of listeners) l()
}
set(load)

/** The parts of the wait, with their share of it (from how long they take): the files, building, preparing the shaders. */
const STAGES = { fetch: ["Fetching the plant", 0, 0.36], build: ["Building the booth", 0.36, 0.45], light: ["Setting up the light", 0.45, 1] } as const

export function report(stage: keyof typeof STAGES, share: number) {
  const [name, from, to] = STAGES[stage]
  const total = from + (to - from) * share
  if (load.up && total >= load.share) set({ ...load, share: total, stage: name })
}
/** Seconds: the last of the paint goes on, then the car drives off. The same numbers are in index.css (.load). */
export const FINISH = 0.5
const LEAVE = 1.25
let clear = 0
/** The screen still hides the opening: the world waits with it, so the drawing turns solid in sight. */
export const covered = () => load.up || performance.now() < clear
/** The world is ready; or it cannot run here or the reader does not want to wait (early), and the car leaves at once, as it is. */
export function letIn(early = false) {
  if (!load.up) return
  const finish = early ? 0 : FINISH
  clear = performance.now() + (finish + 0.35) * 1000
  set({ ...load, up: false, share: early ? load.share : 1 })
  window.setTimeout(() => set({ ...load, gone: true }), (finish + LEAVE) * 1000)
}

/** The car's pictures: from the side, or from above on an upright screen. Asked for before anything else on the page. */
export const upright = matchMedia("(max-aspect-ratio: 1/1)").matches
const picture = (name: string) => asset(`world/load/${upright ? "top" : "side"}-${name}.webp`)
export const CAR = { line: picture("line"), fill: picture("fill"), primer: picture("primer"), paint: picture(currentLook()) }
/** The pictures and the display face are there, or failed. False: without the car, and the number tells it alone. */
export const carReady = wanted
  ? Promise.allSettled([document.fonts.load('750 1em "Anybody Variable"'), ...Object.values(CAR).map((src) => {
      const image = new Image()
      image.fetchPriority = "high"
      image.src = src
      return image.decode()
    })]).then((all) => all.every((r) => r.status === "fulfilled"))
  : Promise.resolve(false)

/** One part of it, so that Home is not rendered again at every step of the lamp. */
export const useLoading = <T,>(part: (load: Load) => T) =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    () => part(load),
  )
