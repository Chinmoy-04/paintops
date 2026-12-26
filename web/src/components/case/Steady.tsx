import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Keeps its place while a run plays: as high as the highest thing it will show. `sizes` are laid out unseen in the same
 * place, so this holds at every width and text size, without fixed heights.
 */
export function Steady({ sizes, className, children }: { sizes: ReactNode[]; className?: string; children: ReactNode }) {
  return (
    <div className={cn("grid min-w-0 [&>*]:col-start-1 [&>*]:row-start-1 [&>*]:min-w-0", className)}>
      {sizes.map((size, i) => (
        <div key={i} className="pointer-events-none invisible" aria-hidden inert>
          {size}
        </div>
      ))}
      <div>{children}</div>
    </div>
  )
}
