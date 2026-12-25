import { PauseIcon, PlayIcon, RadioIcon, SkipBackIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { clock } from "@/lib/format"
import type { Playback } from "@/lib/playback"
import { describeStep, KIND_COLOR } from "@/lib/steps"
import type { Step } from "@/lib/types"
import { cn } from "@/lib/utils"

type Props = { steps: Step[]; playback: Playback; live: boolean }

/** Replay: the whole page is redrawn from the first N stored steps. Every step is a tick. */
export function Scrubber({ steps, playback, live }: Props) {
  const { at, playing, play, pause, seek, toEnd } = playback
  const total = steps.length
  const current = at > 0 ? steps[at - 1] : undefined
  const following = !playback.replaying

  return (
    <div className="flex flex-col gap-2 border-y border-border bg-sidebar px-5 py-3">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Back to the first step"
          onClick={() => seek(0)}
          disabled={total === 0}
        >
          <SkipBackIcon />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={playing ? "Pause replay" : "Replay from here"}
          onClick={playing ? pause : play}
          disabled={total === 0}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </Button>
        <div className="relative flex-1 px-1">
          {/* Ticks: one per step, coloured by kind; the slider sits on top. */}
          <div className="pointer-events-none absolute inset-x-1 top-1/2 flex h-3 -translate-y-1/2 gap-px" aria-hidden>
            {steps.map((s, i) => (
              <span key={s.seq} className={cn("flex-1 rounded-[1px]", KIND_COLOR[s.kind] ?? "bg-muted", i >= at && "opacity-25")} />
            ))}
          </div>
          <Slider
            aria-label="Replay position"
            min={0}
            max={Math.max(total, 1)}
            step={1}
            value={[at]}
            onValueChange={(v) => seek(Array.isArray(v) ? v[0] : v)}
            className="relative [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-track]]:bg-transparent"
            disabled={total === 0}
          />
        </div>
        <Button
          variant={following ? "secondary" : "outline"}
          size="sm"
          onClick={toEnd}
          aria-pressed={following}
        >
          <RadioIcon data-icon="inline-start" className={cn(following && live && "text-st-run")} />
          Newest
        </Button>
      </div>
      <p className="tabular truncate text-xs text-muted-foreground" aria-live="polite">
        {total === 0 ? (
          "Waiting for the first step"
        ) : (
          <>
            Step {at} of {total}
            {current && (
              <>
                , {clock(current.ts)}, <span className="text-foreground">{describeStep(current)}</span>
              </>
            )}
          </>
        )}
      </p>
    </div>
  )
}
