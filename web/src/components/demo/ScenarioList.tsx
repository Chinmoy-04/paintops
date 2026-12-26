import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PlayIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useReadOnly } from "@/components/read-only"
import { Explained, Term } from "@/components/Term"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button, buttonVariants } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { SCENARIOS, type Scenario } from "@/content/story"
import { DEFECT_TERMS } from "@/content/terms"
import { api } from "@/lib/api"
import { navigate } from "@/lib/router"
import { cn } from "@/lib/utils"
import { markStarted, setWorld, world } from "@/world/store"

/** How long the camera flies toward the booth before its page opens. The run is already going meanwhile. */
const FLIGHT = 1100

/**
 * The demo scenarios, on Home and in the control room: choose one, by its row or by its booth in the picture (`inPlant`), and
 * start it. Without an API, or when it is read-only, the recorded run of the same scenario plays instead.
 */
export function ScenarioList({ className, inPlant = false }: { className?: string; inPlant?: boolean }) {
  const qc = useQueryClient()
  const [chosen, setChosen] = useState<Scenario>(SCENARIOS[0])
  const health = useQuery({ queryKey: ["api-health"], queryFn: api.health, staleTime: 60_000, retry: 1 })
  const readOnly = useReadOnly()
  const recordedOnly = health.isError || readOnly
  const fly = async (booth: string, work: Promise<unknown>) => {
    if (inPlant && world.live) {
      setWorld({ dive: booth })
      await Promise.all([work, new Promise((r) => setTimeout(r, FLIGHT))])
    } else await work
  }
  const run = useMutation({
    mutationFn: async (s: Scenario) => {
      const accepted = api.runScenario(s.name)
      await fly(s.booth, accepted)
      return accepted
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["stats"] })
      markStarted(res.investigation_id)
      navigate({ name: "investigation", id: res.investigation_id })
    },
    onError: () => setWorld({ dive: null }),
  })
  const recorded = useMutation({
    mutationFn: (s: Scenario) => fly(s.booth, Promise.resolve()),
    onSuccess: (_, s) => navigate({ name: "recorded", scenario: s.name }),
  })
  const pending = run.isPending || recorded.isPending

  useEffect(() => {
    if (!inPlant) return
    setWorld({ highlight: chosen.booth })
    return () => setWorld({ highlight: null })
  }, [inPlant, chosen])

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <fieldset className="panel min-w-0" disabled={pending}>
        <legend className="sr-only">Choose a scenario</legend>
        {SCENARIOS.map((s) => {
          const on = s === chosen
          return (
            <label
              key={s.name}
              className={cn(
                "flex min-h-13 cursor-pointer items-center gap-3 border-b border-border px-4 py-2.5 lg:[@media(max-height:820px)]:min-h-9 lg:[@media(max-height:820px)]:py-1.5 transition-colors duration-200 first:rounded-t-lg last:rounded-b-lg last:border-b-0 has-focus-visible:ring-3 has-focus-visible:ring-ring/60",
                on ? "bg-accent" : "hover:bg-accent/50",
              )}
            >
              <input type="radio" name="scenario" value={s.name} checked={on} onChange={() => setChosen(s)} className="sr-only" />
              <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border-2", on ? "border-paint" : "border-foreground/45")} aria-hidden>
                <span className={cn("size-2.5 rounded-full bg-paint transition-transform duration-200", !on && "scale-0")} />
              </span>
              {/* one line per scenario on a short screen, so that the button below stays in view */}
              <span className="min-w-0 flex-1 lg:[@media(max-height:820px)]:flex lg:[@media(max-height:820px)]:items-baseline lg:[@media(max-height:820px)]:gap-2">
                <span className="block shrink-0 font-semibold">{s.title}</span>
                <span className="block text-sm text-muted-foreground">{"line" in s ? s.line : DEFECT_TERMS[s.defect].plain}</span>
              </span>
              <span className="tabular shrink-0 text-sm">{s.booth.replace("BOOTH-0", "Booth ")}</span>
            </label>
          )
        })}
      </fieldset>

      <div className="flex flex-col gap-1.5 text-sm sm:min-h-[5.5rem]">
        <p className="max-w-[60ch] text-pretty">
          <Explained text={chosen.story} />
        </p>
        <p className="max-w-[60ch] text-pretty">
          <span className="font-semibold">What to expect: </span>
          {chosen.expect}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button size="xl" disabled={pending || (health.isPending && health.fetchStatus !== "idle")} onClick={() => (recordedOnly ? recorded.mutate(chosen) : run.mutate(chosen))}>
          {pending ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
          {pending ? "Starting" : recordedOnly ? "Play the recorded run" : "Start the investigation"}
        </Button>
        {recordedOnly ? (
          <p role="status" className="max-w-[34ch] text-sm text-muted-foreground">
            {readOnly ? "This public demo is read-only, so you see a real run that was recorded." : "The PaintOps API is not running, so you see a real run that was recorded."}
          </p>
        ) : (
          <a href={`#/recorded/${chosen.name}`} className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "px-3")}>
            Or watch a recorded run
          </a>
        )}
      </div>
      {run.isError && (
        <Alert variant="destructive" className="panel">
          <AlertTitle>The investigation did not start</AlertTitle>
          <AlertDescription className="text-foreground">{run.error.message} Try again, or watch a recorded run.</AlertDescription>
        </Alert>
      )}
      <p className="text-xs text-muted-foreground">
        All of it is <Term id="synthetic">synthetic</Term>: no real plant is connected.
      </p>
      {inPlant && <BoothButtons chosen={chosen} disabled={pending} onChoose={setChosen} />}
    </div>
  )
}

/** One button over each booth in the picture. The world keeps them in place (World.tsx); keyboards use the list. */
function BoothButtons({ chosen, disabled, onChoose }: { chosen: Scenario; disabled: boolean; onChoose: (s: Scenario) => void }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current!
    world.booths = [...el.children] as HTMLElement[]
    // they belong to the picture: once the text has scrolled up over it, they go
    const title = document.querySelector("[data-chapter='8'] h2")
    const onScroll = () => el.toggleAttribute("data-covered", !!title && title.getBoundingClientRect().top < window.innerHeight * (window.innerWidth < 1024 ? 0.3 : 0))
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      world.booths = []
    }
  }, [])
  return createPortal(
    <div ref={root} className="booth-buttons" data-tone="light" inert={disabled}>
      {SCENARIOS.map((s) => (
        <button key={s.name} type="button" tabIndex={-1} aria-hidden data-booth={s.booth} data-on={s === chosen || undefined} onClick={() => onChoose(s)} className="booth-button group absolute top-0 left-0 grid place-items-center">
          <span className="rounded-full bg-card px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-foreground shadow-lg transition-colors duration-200 group-hover:bg-foreground group-hover:text-background group-data-on:bg-paint group-data-on:text-background">
            <span className="max-lg:hidden">{s.title}, </span>
            {s.booth.replace("BOOTH-0", "Booth ")}
          </span>
        </button>
      ))}
    </div>,
    document.body,
  )
}
