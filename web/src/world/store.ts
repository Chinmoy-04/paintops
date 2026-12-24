import { PLACES, placeState, storyState, type Place, type State } from "./stations"

// What the pages tell the 3D world, outside React: the canvas reads it every frame, and scrolling must not re-render.

export type View = { kind: "story"; progress: number } | { kind: "place"; place: Place }

const listeners = new Set<() => void>()
export const world = {
  view: { kind: "story", progress: 0 } as View,
  narrow: false,
  /** Booth id a scenario card points at (chapter 8). */
  highlight: null as string | null,
  /** Pointer in -1..1, for the light sweep and a little parallax. */
  pointer: { x: 0, y: 0 },
}

export function setWorld(patch: Partial<typeof world>) {
  Object.assign(world, patch)
  for (const l of listeners) l()
}
export function onWorld(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export function goalState(): State {
  return world.view.kind === "story" ? storyState(world.view.progress, world.narrow) : placeState(world.view.place, world.narrow)
}
export const isPlace = (name: string): name is Place => name in PLACES
