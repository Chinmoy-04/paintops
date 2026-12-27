import { ArrowLeftIcon, FastForwardIcon, GitForkIcon, PauseIcon, PlayIcon, RotateCcwIcon } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { Decision } from "@/components/case/Decision"
import { Evidence } from "@/components/case/Evidence"
import { Inside } from "@/components/case/Inside"
import { Outcome } from "@/components/case/Outcome"
import { Specimen } from "@/components/case/Specimen"
import { StageLine } from "@/components/case/StageLine"
import { Steady } from "@/components/case/Steady"
import { Term } from "@/components/Term"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button, buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { isTerm, TERMS } from "@/content/terms"
import { defectOf, endOfStage, readCase, sayNow, stagesOf, viewOf } from "@/lib/case"
import { words } from "@/lib/format"
import { boothName } from "@/lib/plant"
import { usePlayback } from "@/lib/playback"
import { useLiveRun, useRecordedRun, type RunSource } from "@/lib/run-source"
import { cn } from "@/lib/utils"
import type { Focus } from "@/world/stations"
import { showCase, takeStarted } from "@/world/store"

const reduced = matchMedia("(prefers-reduced-motion: reduce)")

export function Investigation({ id }: { id: string }) {
  return <CasePage run={useLiveRun(id)} name={id} />
}
export function RecordedRun({ scenario }: { scenario: string }) {
  return <CasePage run={useRecordedRun(scenario)} name={scenario} />
}

/** One case from report to result. Everything on the page is read from the steps shown so far, so a replay changes all of it. */
function CasePage({ run, name }: { run: RunSource; name: string }) {
  // a run the reader has just started, and every recording, is told from its beginning
  const [fromStart] = useState(() => takeStarted(name) || window.location.hash.includes("recorded"))
  const live = run.state === "live" || run.state === "connecting"
  const playback = usePlayback(run.steps, live, fromStart)
  const c = useMemo(() => readCase(run.steps, playback.at), [run.steps, playback.at])
  const [focus, setFocus] = useState<Focus | null>(null)
  const [deciding, setDeciding] = useState(false)
  const d = run.detail

  const busy = playback.playing || (run.state === "live" && !c.waitsFor)
  useEffect(() => showCase(run.steps.length ? viewOf(c, focus) : null, busy), [c, focus, busy, run.steps.length])
  useEffect(() => () => showCase(null, false), [])

  // The button that was pressed is gone, so a keyboard goes on from here and not from the top of the menu.
  const title = useRef<HTMLHeadingElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (document.activeElement === document.body) title.current?.focus({ preventScroll: true })
  }, [])

  // what is already stored of the run says how much room the page will need, so nothing moves while it is shown
  const end = useMemo(() => readCase(run.steps), [run.steps])
  const sentences = useMemo(() => [...new Map(run.steps.flatMap((s, i) => (s.namespace ? [] : [sayNow(readCase(run.steps, i + 1))])).map((x) => [x.now + x.why, x])).values()], [run.steps])
  const { now, why } = sayNow(c)
  const stages = stagesOf(c)
  const event = c.event ?? d?.event
  const defect = defectOf(event)
  const term = defect && isTerm(defect) ? defect : null
  // the decision belongs to the newest state of the run only, and a what-if copy cannot be approved
  const older = playback.replaying && !playback.playing && !deciding
  const canDecide = c.waitsFor === "decision" && !d?.fork_of && (!older || playback.at === run.steps.length)

  if (run.error)
    return (
      <div className="flex max-w-2xl flex-col gap-5 px-5 pt-32 pb-10 lg:px-8">
        <h1 className="display text-[clamp(1.9rem,3.4vw,3.25rem)] text-paint">Investigation</h1>
        <Alert variant="destructive" className="panel">
          <AlertTitle>This investigation could not be loaded</AlertTitle>
          <AlertDescription className="text-foreground">{run.error instanceof Error ? run.error.message : String(run.error)} You can still watch a recorded run.</AlertDescription>
        </Alert>
        <div className="flex flex-wrap gap-2">
          <a href="#/recorded/booth03_orange_peel" className={buttonVariants({ size: "lg" })}>
            <PlayIcon data-icon="inline-start" />
            Watch a recorded run
          </a>
          <a href="#/demo" className={buttonVariants({ size: "lg", variant: "outline" })}>
            All scenarios
          </a>
        </div>
      </div>
    )

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="case-hero flex flex-col gap-4 px-5 pt-5 pb-4 lg:px-8 lg:pt-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <a href="#/demo" className="flex min-h-8 items-center gap-1 rounded-full bg-background/80 pr-3 pl-2 underline-offset-4 hover:underline pointer-coarse:min-h-11">
            <ArrowLeftIcon className="size-4" aria-hidden />
            All scenarios
          </a>
          {d?.fork_of && (
            <a href={`#/compare/${d.fork_of}/${run.id}`} className="flex items-center gap-1 underline underline-offset-4">
              <GitForkIcon className="size-3.5" aria-hidden />
              What-if copy: compare it
            </a>
          )}
        </div>
        <div className="case-title flex max-w-[40rem] flex-col gap-1.5">
          <h1 ref={title} tabIndex={-1} className="display outline-none text-[clamp(1.9rem,3.4vw,3.25rem)] text-paint">
            {event ? (
              <>
                {term ? TERMS[term].label : words(defect).replace(/^./, (x) => x.toUpperCase()) || "New report"} at {boothName(event.booth_id)}
              </>
            ) : (
              "Investigation"
            )}
          </h1>
          {event && <p>{term ? <Term id={term}>{TERMS[term].plain.replace(/^./, (x) => x.toUpperCase())}</Term> : "The defect has no name yet"}</p>}
        </div>
        {run.steps.length ? (
          <>
            <Steady sizes={sentences.map((x) => <Sentence key={x.now} {...x} />)} className="min-h-[7.5rem] max-w-[36rem]">
             <div className="flex flex-col gap-1">
              <p ref={status} tabIndex={-1} className={cn(NOW, "outline-none", c.waitsFor && "text-st-wait")} role="status">
                {now}
              </p>
              <p className="text-pretty">{why}</p>
              {canDecide && (
                <button type="button" onClick={() => document.querySelector<HTMLElement>("#decision input, #decision button")?.focus()} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "self-start not-focus:sr-only")}>
                  Go to your decision
                </button>
              )}
             </div>
            </Steady>
            <div className="flex max-w-[48rem] flex-col gap-2">
              <StageLine stages={stages} waiting={c.waitsFor === "decision"} onGo={(id) => playback.seek(endOfStage(run.steps, id))} />
              <PlaybackBar playback={{ ...playback, toEnd: () => (playback.toEnd(), status.current?.focus({ preventScroll: true })) }} total={run.steps.length} live={run.state === "live"} deciding={deciding} />
            </div>
          </>
        ) : (
          <div className="flex max-w-[36rem] flex-col gap-3" role="status" aria-label="Loading the run">
            <Skeleton className="h-8 w-80 max-w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </header>

      {run.steps.length > 0 && (
        <div className="grid gap-4 px-5 lg:px-8 xl:grid-cols-[minmax(0,1fr)_27rem]">
          {/* On a phone the decision comes first, with its reason; the evidence follows it. */}
          <div className={cn("flex min-w-0 flex-col gap-4", (canDecide || c.moment === "approved" || c.moment === "rejected") && "max-xl:order-2")}>
            {d?.image && (
              <Specimen
                detail={d}
                seen={c.photo === "seen" || c.photo === "failed"}
                asking={c.waitsFor === "label" && !older}
                onLabelled={async () => {
                  playback.pause()
                  await run.refresh()
                  playback.resume()
                }}
              />
            )}
            <Evidence c={c} end={end} detail={d} focus={focus} onFocus={setFocus} />
          </div>
          <div className="min-w-0">
            {canDecide ? (
              <Decision
                key={c.revisions}
                c={c}
                recorded={!!run.recorded}
                onDecide={async (choice) => {
                  // what the decision causes is shown step by step, from here
                  setDeciding(true)
                  setFocus(null)
                  playback.pause()
                  try {
                    await run.decide(choice)
                    playback.resume()
                    status.current?.focus({ preventScroll: true })
                    if (window.innerWidth < 1280) window.scrollTo({ top: 0, behavior: reduced.matches ? "instant" : "smooth" })
                  } catch (e) {
                    playback.toEnd()
                    throw e
                  } finally {
                    setDeciding(false)
                  }
                }}
              />
            ) : (
              <Outcome c={c} detail={d} recorded={!!run.recorded} />
            )}
          </div>
          <div className="min-w-0 max-xl:order-3 xl:col-span-2">
            <Inside run={run} playback={playback} />
          </div>
        </div>
      )}
    </div>
  )
}

const NOW = "text-xl leading-snug font-semibold text-balance md:text-2xl"
const Sentence = ({ now, why }: { now: string; why: string }) => (
  <div className="flex flex-col gap-1">
    <p className={NOW}>{now}</p>
    <p className="text-pretty">{why}</p>
  </div>
)

/** Says when the page does not show the newest state, and leads back to it. */
function PlaybackBar({ playback, total, live, deciding }: { playback: ReturnType<typeof usePlayback>; total: number; live: boolean; deciding: boolean }) {
  const { at, playing, replaying, play, pause, toEnd } = playback
  const button = "pointer-coarse:h-11"
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-2 text-sm pointer-coarse:min-h-11">
      {playing ? (
        <>
          <Button variant="outline" size="sm" className={button} onClick={pause}>
            <PauseIcon data-icon="inline-start" />
            Pause
          </Button>
          <Button variant="outline" size="sm" className={button} onClick={toEnd}>
            <FastForwardIcon data-icon="inline-start" />
            Skip ahead
          </Button>
          {/* with a real model the steps can come slower than they are shown: then this would not be true */}
          {(at < total - 2 || !live) && <span className="text-muted-foreground max-sm:hidden">Shown slower than it ran, so that you can follow.</span>}
        </>
      ) : replaying && !deciding ? (
        <>
          <Button variant="outline" size="sm" className={button} onClick={play}>
            <PlayIcon data-icon="inline-start" />
            Go on
          </Button>
          <Button variant="outline" size="sm" className={button} onClick={toEnd}>
            <FastForwardIcon data-icon="inline-start" />
            Back to now
          </Button>
          <span className="tabular text-muted-foreground">
            You see the run as it was at step {at} of {total}.
          </span>
        </>
      ) : (
        !live && !deciding && (
          <Button variant="ghost" size="sm" className={cn("-ml-2.5", button)} onClick={play}>
            <RotateCcwIcon data-icon="inline-start" />
            Watch it again
          </Button>
        )
      )}
    </div>
  )
}
