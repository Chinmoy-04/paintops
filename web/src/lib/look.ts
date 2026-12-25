import { useSyncExternalStore } from "react"

// The theme: which paint the whole site and the 3D world wear. The colours are the [data-look] blocks in index.css; the first
// one is the default, in :root. The choice stays in this browser. `?look=red` shows one without storing it.

export const LOOKS = [
  ["petrol", "Petrol and copper"],
  ["gulf", "Sky blue"],
  ["cobalt", "Cobalt"],
  ["graphite", "Graphite and orange"],
  ["sand", "Sand"],
  ["copper", "Copper"],
  ["racing", "Racing green"],
  ["titanium", "Titanium"],
  ["red", "Signal red"],
] as const
export type Look = (typeof LOOKS)[number][0]
export const DEFAULT_LOOK: Look = LOOKS[0][0]

const KEY = "paintops-look"
const known = (id: string | null): Look => LOOKS.find(([k]) => k === id)?.[0] ?? DEFAULT_LOOK
const listeners = new Set<() => void>()

function stored() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null // storage is blocked: the default, and the choice lasts until the page closes
  }
}
let look = known(new URLSearchParams(window.location.search).get("look") ?? stored())

const wear = () => {
  if (look === DEFAULT_LOOK) delete document.documentElement.dataset.look
  else document.documentElement.dataset.look = look
}
wear()

export function setLook(id: Look) {
  if (id === look) return
  look = id
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // see stored()
  }
  const change = () => {
    wear()
    for (const l of listeners) l()
  }
  // one soft change of the whole picture, 3D included
  if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(change)
  else change()
}
export function onLook(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const currentLook = () => look
export const useLook = () => useSyncExternalStore(onLook, currentLook)
