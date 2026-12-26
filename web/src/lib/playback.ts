import { useEffect, useState } from "react"
import type { Step } from "./types"

// A run in demo mode is over in about two seconds, too fast to follow. So a run that is watched from its start is shown at a
// pace one can read, with a button to skip. The replay is the same thing, started later.

/** How long a step stays the newest one, in ms: the graph's own steps longest, an agent's inner steps short. */
function hold(step: Step): number {
  if (step.kind === "run_started" || step.kind === "run_finished") return 150
  if (step.namespace && step.kind === "node") return step.payload.tool_log ? 380 : 45 // a result has just appeared
  if (step.kind === "tool_call" || step.kind === "tool_result") return 170
  // time to look at the photo, and then at the model's answer
  const event = step.payload.event as { image_id?: string | null } | undefined
  if (event?.image_id && (step.node === "intake" || step.node === "classify_defect")) return 1900
  return step.node === "critique" || step.node === "synthesise" ? 1000 : 480
}

export type Playback = {
  /** How many steps are shown. */
  at: number
  /** False while all steps are shown and new ones appear at once. */
  replaying: boolean
  playing: boolean
  play: () => void
  pause: () => void
  seek: (to: number) => void
  /** Back to the newest step. */
  toEnd: () => void
  /** Go on from `pause`, also when that was the newest step: what has arrived since is then shown step by step. */
  resume: () => void
}

/** `live`: more steps may still arrive. `fromStart`: the reader has just started this run. */
export function usePlayback(steps: Step[], live: boolean, fromStart: boolean): Playback {
  const [position, setPosition] = useState<number | null>(fromStart ? 0 : null)
  const [playing, setPlaying] = useState(fromStart)
  const total = steps.length
  const at = position === null ? total : Math.min(position, total)

  useEffect(() => {
    if (!playing || (at >= total && (live || !total))) return
    const id = window.setTimeout(
      () => {
        if (at + 1 >= total && !live) {
          setPlaying(false)
          setPosition(null)
        } else setPosition(at + 1)
      },
      at ? hold(steps[at - 1]) : 0,
    )
    return () => window.clearTimeout(id)
  }, [playing, at, total, live, steps])

  return {
    at,
    replaying: position !== null,
    playing,
    play: () => {
      if (at >= total) setPosition(0)
      else setPosition(at)
      setPlaying(true)
    },
    pause: () => {
      setPosition(at)
      setPlaying(false)
    },
    seek: (to) => {
      setPlaying(false)
      setPosition(to >= total ? null : to)
    },
    toEnd: () => {
      setPlaying(false)
      setPosition(null)
    },
    resume: () => setPlaying(true),
  }
}
