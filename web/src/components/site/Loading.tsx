import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { letIn, useLoading } from "@/world/loading"

/** The foot of Home's loading screen: what is happening, how far it is, and a way past it for whoever has waited a little. */
export function Loading() {
  const { share, stage } = useLoading()
  const [patient, setPatient] = useState(true)
  useEffect(() => {
    const id = window.setTimeout(() => setPatient(false), 3000)
    return () => window.clearTimeout(id)
  }, [])
  const percent = Math.round(share * 100)
  return (
    <div data-tone="light" className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-4 bg-linear-to-t from-background to-transparent px-5 pt-4 pb-6 text-foreground md:px-10 md:pt-16 md:pb-9">
      <div className="flex min-h-14 items-end justify-between gap-6">
        <div className="flex min-h-11 items-center gap-3 md:gap-5">
          <p className="text-base font-medium">{stage}</p>
          {!patient && (
            <Button variant="outline" size="lg" className="animate-in duration-500 fade-in" onClick={letIn}>
              Skip
            </Button>
          )}
        </div>
        <p className="display tabular text-[clamp(2.4rem,5vw,4.5rem)] leading-none text-paint" aria-hidden>
          {percent}%
        </p>
      </div>
      <div role="progressbar" aria-label="Loading the 3D plant" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-1 overflow-hidden rounded-full bg-foreground/15">
        <div className="h-full origin-left rounded-full bg-paint transition-transform duration-700 ease-sweep" style={{ transform: `scaleX(${share})` }} />
      </div>
    </div>
  )
}
