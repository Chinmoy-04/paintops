import type { Booth } from "@/lib/types"
import { navigate } from "@/lib/router"
import { endFlight, setWorld, world } from "@/world/store"
import { P } from "../../../sims/booth/kin.js"

/** Into a booth: the page fades, the camera flies down in one move, and the booth's page appears as it arrives. Without the live world it just opens. */
export function enterBooth({ booth_id: id, booth_type: coat }: Booth) {
  const go = () => navigate({ name: "booth", id })
  if (!world.live || !world.shown) return go()
  if (world.fly) return
  document.documentElement.dataset.flight = ""
  setWorld({ fly: id, close: { id, coat, speed: P.nominal, view: "front", turn: { x: 0, y: 0 } } })
  window.setTimeout(() => world.fly === id && go(), 320) // the old page has faded by then
  window.setTimeout(() => world.fly === id && endFlight(), 6000) // the page must come back even if the picture stops
}
