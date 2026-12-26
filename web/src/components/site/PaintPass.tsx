import { memo } from "react"
import { cn } from "@/lib/utils"
import { world } from "@/world/store"

/** The page transition: one pass of the signature paint. A new `pass` key plays it once. The flight into a booth is a transition of its own. */
export const PaintPass = memo(function PaintPass({ pass }: { pass: string }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
      <div key={pass} className={cn("absolute -inset-y-8 inset-x-0", world.fly ? "hidden" : "paint-pass")} />
    </div>
  )
})
