import { navigate } from "@/lib/router"
import { setWorld, world } from "@/world/store"

/** Into a booth: the camera flies down to it, and its page opens behind the transition. Without the live world it just opens. */
export function enterBooth(id: string) {
  const go = () => navigate({ name: "booth", id })
  if (!world.live || !world.shown) return go()
  setWorld({ dive: id })
  window.setTimeout(go, 1100)
}
