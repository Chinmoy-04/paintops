import { flushSync } from "react-dom"
import { caseLit, caseState, closeUp, controlState, graphState, LAST, PLACES, placeState, plantState, storyState, type BoothView, type CaseView, type Place, type State } from "./stations"

// What the pages tell the 3D world, outside React: the canvas reads it every frame, and scrolling must not re-render.

export type View = { kind: "story"; progress: number; chapter: number } | { kind: "place"; place: Place }

/** What the control room says about a booth; `null` when nothing is special there. */
export type Sign = "wait" | "fail" | "run" | null

const listeners = new Set<() => void>()
export const world = {
  view: { kind: "story", progress: 0, chapter: 0 } as View,
  narrow: false,
  /** True while the 3D world draws; it then sets --day (the hall's light) itself, in step with the picture. */
  live: false,
  /** Booth id a scenario card points at (chapter 8). */
  highlight: null as string | null,
  /** The booth the camera flies into, from the moment an investigation is started until its page opens. */
  dive: null as string | null,
  /** The booth the camera is on its way into, from the control room to the close-up (`flightState`). */
  fly: null as string | null,
  /** The investigation on screen; the booth shows where it stands. */
  case: null as CaseView | null,
  /** Something is happening in the booth right now (a run, a replay): keep drawing. */
  busy: false,
  /** Buttons laid over the booths that can be chosen (data-booth), kept in place by the world. */
  booths: [] as HTMLElement[],
  /** Each booth's state in the control room, and when its last step arrived (performance.now). */
  signs: {} as Record<string, Sign>,
  pulses: {} as Record<string, number>,
  /** The control room's plant is on screen: its lines run. */
  shown: false,
  /** The booth of the close-up: its coat, its line speed in m/min, and where the reader looks from. */
  close: { id: "BOOTH-03", coat: "clear", speed: 3.5, view: "front" as BoothView, turn: { x: 0, y: 0 } },
  /** The knowledge graph: the booths at the two ends of the trail, how far the reader has turned the plant, and who draws over it. */
  trail: null as { from: string; to: string | null } | null,
  turn: 0,
  over: null as ((camera: { projectionMatrix: { elements: number[] }; matrixWorldInverse: { elements: number[] } }, width: number, height: number) => void) | null,
  /** The names of the booth's layers in chapter 7: the world keeps them on their layers. */
  tags: [] as HTMLElement[],
  /** The page's own bars and words over the results in chapter 5: the world keeps them in place. */
  chart: null as HTMLElement | null,
  /** Pointer in -1..1, for the light sweep and a little parallax. */
  pointer: { x: 0, y: 0 },
}

export function setWorld(patch: Partial<typeof world>) {
  Object.assign(world, patch)
  for (const l of listeners) l()
}
/** The flight is over, or the reader has gone elsewhere: the page comes back (`data-flight` in index.css). */
export function endFlight() {
  world.fly = null
  delete document.documentElement.dataset.flight
}
export function onWorld(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** The hall's light for the haze behind the story's text. Set on that one element, so the page is not restyled. */
export function setDay(day: number) {
  const haze = document.querySelector<HTMLElement>(".story-haze")
  const value = day.toFixed(3)
  if (haze && haze.style.getPropertyValue("--day") !== value) haze.style.setProperty("--day", value)
}

export function goalState(): State {
  if (world.dive) return plantState(world.dive, true, world.narrow)
  if (world.view.kind === "story") return world.highlight && world.view.progress >= LAST - 0.02 ? plantState(world.highlight, false, world.narrow) : storyState(world.view.progress, world.narrow)
  if (world.view.place === "control") return controlState(world.highlight, world.narrow)
  if (world.view.place === "booth") return closeUp(world.close.view, world.close.turn, world.narrow)
  if (world.view.place === "graph") return graphState(world.turn, world.narrow)
  return world.view.place === "investigation" && world.case ? caseState(world.case, world.narrow) : placeState(world.view.place, world.narrow)
}
export const isPlace = (name: string): name is Place => name in PLACES

/** The page of an investigation tells the booth where the case stands. When that turns the page from dark to light, both change softly. */
export function showCase(next: CaseView | null, busy: boolean) {
  const before = world.case
  const turns = before && next && caseLit(before.moment) !== caseLit(next.moment)
  const change = () => setWorld({ case: next, busy })
  if (turns && document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(() => flushSync(change)).ready.catch(() => {}) // cut short by the next one: the change itself is made
  else change()
}
/** The light of the case on screen, for the page's tone. */
export const caseIsLit = () => (world.case ? caseLit(world.case.moment) : false)

let started: string | null = null
/** Remembers the run the reader has just started, so that its page tells it from the beginning. */
export const markStarted = (id: string) => void (started = id)
export const takeStarted = (id: string) => started === id
