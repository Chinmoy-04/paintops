// How much the 3D world draws. Chosen once from what the device reports, then only ever lowered when frames are slow.

export type Tier = "high" | "medium" | "low" | "still"
export type Caps = { webgl: boolean; webgpu: boolean; reducedMotion: boolean; coarsePointer: boolean; width: number; cores: number; memory: number }

export function pickTier(c: Caps): Tier {
  if (c.reducedMotion || (!c.webgl && !c.webgpu)) return "still"
  if (c.width < 768 || (c.coarsePointer && c.width < 1100)) return "low"
  if (c.webgpu && c.cores >= 8 && c.memory >= 8) return "high"
  return "medium"
}

export const SETTINGS = {
  high: { dpr: 1.5, air: 1400, mist: 420, points: 4200, shafts: 10, focus: true, reflection: 0.5, bloom: true, ao: true, shadow: 2048, softShadow: true, traffic: 11 },
  medium: { dpr: 1.25, air: 600, mist: 180, points: 2200, shafts: 6, focus: false, reflection: 0.35, bloom: true, ao: false, shadow: 1024, softShadow: false, traffic: 11 },
  low: { dpr: 1.25, air: 220, mist: 60, points: 700, shafts: 0, focus: false, reflection: 0, bloom: false, ao: false, shadow: 0, softShadow: false, traffic: 7 },
} as const

const LOWER: Record<Exclude<Tier, "still">, Exclude<Tier, "still"> | null> = { high: "medium", medium: "low", low: null }

/**
 * Watches frame times. After each window of frames it says "lower" when the typical frame was slower than the limit;
 * a single long frame (a shader compiling, a tab switch) does not count.
 */
export function governor(limitMs = 24, window = 90) {
  let times: number[] = []
  return {
    push(ms: number): "ok" | "lower" {
      if (ms > 250) return "ok" // the tab was hidden or the machine slept
      times.push(ms)
      if (times.length < window) return "ok"
      const median = [...times].sort((a, b) => a - b)[window >> 1]
      times = []
      return median > limitMs ? "lower" : "ok"
    },
  }
}
export const lowerTier = (t: Exclude<Tier, "still">) => LOWER[t]

/** Reads the device. `?tier=low` (or high, medium, still) forces one, for testing. */
export async function detectTier(): Promise<Tier> {
  const forced = new URLSearchParams(window.location.search).get("tier")
  if (forced && ["high", "medium", "low", "still"].includes(forced)) return forced as Tier
  const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> }; deviceMemory?: number }
  let webgpu = false
  let webgl = false
  try {
    webgpu = !!(await nav.gpu?.requestAdapter())
  } catch {
    // reported but unusable: WebGL decides
  }
  try {
    webgl = !!document.createElement("canvas").getContext("webgl2")
  } catch {
    // no WebGL either
  }
  return pickTier({
    webgl,
    webgpu,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    coarsePointer: matchMedia("(pointer: coarse)").matches,
    width: window.innerWidth,
    cores: nav.hardwareConcurrency ?? 4,
    memory: nav.deviceMemory ?? 8, // Firefox and Safari do not report it
  })
}
