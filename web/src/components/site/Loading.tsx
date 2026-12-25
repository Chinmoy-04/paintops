import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { CAR, carReady, letIn, upright, useLoading } from "@/world/loading"
import { Wordmark } from "./Wordmark"

const MIST = 0.09 // how long the soft edge of the primer is, as a share of the picture (index.css)

/**
 * Home's loading screen: an ink drawing of the car gets its primer and its paint as the 3D world loads, under a lamp that stands
 * where the loading stands. Then the car drives off and draws the screen away behind it. Everything moves by `translate` alone,
 * which keeps running while the browser is busy preparing the world.
 */
export function Loading() {
  const { up, share, stage } = useLoading((l) => l)
  const [patient, setPatient] = useState(true)
  const [drawn, setDrawn] = useState<"waiting" | "car" | "number">("waiting")
  useEffect(() => {
    const id = window.setTimeout(() => setPatient(false), 3000)
    void carReady.then((car) => setDrawn(car ? "car" : "number"))
    return () => window.clearTimeout(id)
  }, [])
  const percent = Math.round(share * 100)
  const count = useCount(percent)
  const appear = cn("transition-opacity duration-500", drawn === "waiting" ? "opacity-0" : "opacity-100")
  // the car fills 82% of its picture, and the primer is a little ahead of the paint
  const paint = 0.09 + share * 0.82
  const primer = 0.09 + Math.min(1, share * 1.04 + 0.18) * 0.82
  return (
    <div data-tone="light" data-upright={upright || undefined} data-leaving={up ? undefined : share < 1 ? "early" : "done"} className="load fixed inset-0 z-50 text-foreground">
      <Cut from={up ? 0 : 1} className="load-screen">
        <div className="absolute inset-0 bg-background" />
        <p className={cn("load-number display tabular", appear)} aria-hidden>
          {count}
        </p>
        <div className={cn("load-car", appear, drawn === "number" && "hidden")} aria-hidden>
          <Cut from={primer - MIST} className="load-mist">
            <div className="absolute inset-0 bg-background" style={{ mask: `url(${CAR.fill}) center / 100% 100%` }} />
            <div className="absolute inset-0 bg-paint" style={{ mask: `url(${CAR.line}) center / 100% 100%` }} />
          </Cut>
          <Cut from={paint}>
            <Cut from={primer - 1} className="load-mist-end">
              <img src={CAR.primer} alt="" className="size-full" />
            </Cut>
          </Cut>
          <Cut from={paint - 1}>
            <img src={CAR.paint} alt="" className="size-full" />
          </Cut>
          <div className="load-lamp" style={{ "--from": paint } as CSSProperties} />
        </div>
        <div className={cn("absolute inset-x-0 top-0 flex h-20 items-center px-5 md:h-24 md:px-10", appear)}>
          <Wordmark />
        </div>
        <div className="absolute inset-x-0 bottom-0 flex min-h-16 items-center justify-between gap-6 px-5 pb-6 md:min-h-19 md:px-10 md:pb-9">
          <p key={stage} className="animate-in text-lg font-medium duration-500 fade-in slide-in-from-bottom-2">
            {stage}
          </p>
          {!patient && up && (
            <Button variant="outline" size="lg" className="animate-in duration-500 fade-in" onClick={() => letIn(true)}>
              Skip
            </Button>
          )}
        </div>
      </Cut>
      <div role="progressbar" aria-label="Loading the 3D plant" aria-valuetext={`${stage}, ${percent}%`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} />
    </div>
  )
}

/** Shows its content from a share of its length on (0.3: without the first 30%), or up to one (-0.7: the first 30%). */
function Cut({ from, className, children }: { from: number; className?: string; children: ReactNode }) {
  return (
    <div className={cn("load-cut", className)} style={{ "--from": from } as CSSProperties}>
      <div>{children}</div>
    </div>
  )
}

/** Counts to a number instead of jumping there, at the lamp's pace however few frames the busy browser draws. */
function useCount(to: number) {
  const [n, setN] = useState(0)
  const last = useRef(0)
  useEffect(() => {
    if (n === to) return
    last.current ||= performance.now()
    const id = requestAnimationFrame(() => {
      const now = performance.now()
      const left = (to - n) * Math.exp((last.current - now) / 300)
      last.current = Math.abs(left) < 0.5 ? 0 : now
      setN(last.current ? to - left : to)
    })
    return () => cancelAnimationFrame(id)
  }, [n, to])
  return Math.round(n)
}
