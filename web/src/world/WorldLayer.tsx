import { Component, lazy, Suspense, useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react"
import { DEFAULT_LOOK, useLook } from "@/lib/look"
import { cn } from "@/lib/utils"
import { letIn, useLoading } from "./loading"
import { onWorld, setWorld, world } from "./store"
import { detectTier, type Tier } from "./tier"

// The layer behind every page. Text never waits for it: the page renders first, then a still, then the live scene.

const World = lazy(() => import("./World"))

/** The still that belongs to the current view. */
function stillName(): string {
  return world.view.kind === "story" ? `story-${world.view.chapter}` : world.view.place
}

class Guard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onFail()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

export function WorldLayer({ work, tone }: { work: boolean; tone: "light" | "dark" }) {
  const [tier, setTier] = useState<Tier | null>(null)
  const [ready, setReady] = useState(false)
  const [covered, setCovered] = useState(false) // the live world has faded in completely over the still
  const [still, setStill] = useState(stillName)
  const [reduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches)

  useEffect(() => {
    // After the first paint, so the text is on screen before any 3D is requested.
    const id = window.setTimeout(() => void detectTier().then(setTier), 60)
    const size = () => setWorld({ narrow: window.innerWidth < 1024 })
    const move = (e: PointerEvent) => {
      if (e.pointerType === "mouse") setWorld({ pointer: { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 } })
    }
    size()
    window.addEventListener("resize", size)
    window.addEventListener("pointermove", move, { passive: true })
    const off = onWorld(() => setStill(stillName()))
    return () => {
      window.clearTimeout(id)
      window.removeEventListener("resize", size)
      window.removeEventListener("pointermove", move)
      off()
    }
  }, [])

  const fail = useCallback(() => setTier("still"), [])
  const show = useCallback(() => {
    setReady(true)
    letIn()
  }, [])
  const load = useLoading()
  useEffect(() => {
    if (tier === "still") letIn()
  }, [tier])
  const look = useLook() // the stills are in the default colours: another theme shows them without colour
  const live = tier !== null && tier !== "still"
  useEffect(() => {
    document.documentElement.dataset.world = live && ready ? "live" : "still"
  }, [live, ready])
  // While the live world loads, the opening is a drawing that draws itself; the world then starts from the same drawing.
  const plan = still === "story-0" && !reduced && tier !== "still"
  const file = plan ? "plan" : still
  return (
    <div className="world-layer pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-background" data-tone={plan ? "light" : undefined} aria-hidden>
      {!(live && covered) && (
        <picture key={file} className={cn(plan && "plan-draws", look !== DEFAULT_LOOK && "grayscale")} style={plan ? { "--drawn": load.share } as CSSProperties : undefined}>
          <source media="(max-width: 1023px)" srcSet={`${import.meta.env.BASE_URL}world/${file}-m.webp`} />
          <img src={`${import.meta.env.BASE_URL}world/${file}.webp`} alt="" className="absolute inset-0 size-full object-cover" />
        </picture>
      )}
      {live && (
        <div onTransitionEnd={() => setCovered(ready)} className={cn("absolute inset-0 transition-opacity duration-700", ready ? "opacity-100" : "opacity-0")}>
          <Guard onFail={fail}>
            <Suspense fallback={null}>
              <World tier={tier} onReady={show} onFail={fail} />
            </Suspense>
          </Guard>
        </div>
      )}
      {work && <div data-tone={tone} className="work-scrim absolute inset-0" />}
    </div>
  )
}
