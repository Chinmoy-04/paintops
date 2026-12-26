import { useSyncExternalStore } from "react"

/** From 80rem there is room for the picture beside the text; below, the names on it would lie on the text. */
const wide = matchMedia("(min-width: 80rem)")
const onChange = (fn: () => void) => {
  const o = new MutationObserver(fn)
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-world"] }) // WorldLayer sets it
  wide.addEventListener("change", fn)
  return () => {
    o.disconnect()
    wide.removeEventListener("change", fn)
  }
}
/** The live 3D world is on screen and has room, so a page may draw over it. */
export const usePicture = () => useSyncExternalStore(onChange, () => wide.matches && document.documentElement.dataset.world === "live")
