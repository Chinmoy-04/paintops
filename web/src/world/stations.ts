// Where the camera stands and what the world shows, as plain numbers. No three.js here, so Node can test it.
//
// The world is one state vector. Home scrolls through STORY (one key per beat, at a fractional chapter number);
// every app page has one fixed station in PLACES. The same scroll position always gives the same state.
//
// Units are metres. The line runs along +x: primer booth, base booth, clearcoat booth (the detailed one, x -5..7),
// inspection tunnel (x 10..22), rework bay (x 34). The car of the story stands at x = 2.8 + dist.

export const CHANNELS = [
  "px", "py", "pz", // camera position
  "tx", "ty", "tz", // camera target
  "fov",
  "sx", "sy", // picture shift, as a share of the viewport (+x moves the subject right, +y moves it down)
  "dist", // how far the line has moved
  "key", // ceiling light strips
  "wall", // coloured wall lights
  "xray", // 0 solid, 1 lines
  "env", "equip", "proc", "hist", // what each specialist looks at
  "wait", // yellow: a person is needed
  "ok", // green: approved
  "peel", // defects in the clearcoat: orange peel,
  "crater", // fisheye craters,
  "dust", // dust under the clear,
  "run", // runs down the sides,
  "shade", // a front end in another shade of the colour
  "blur", // how much of the picture is out of focus
  "focus", // where it is sharp, as a share of the way to the target
  "tunnel", // inspection lights
  "explode", // the booth in layers
  "plant", // the other eight booths
  "day", // 1: the hall is daylit (production); 0: dark (agents are investigating)
] as const
export type Channel = (typeof CHANNELS)[number]
export type State = Record<Channel, number>
export type Key = { at: number } & Partial<State>

export const CHAPTERS = ["Opening", "The problem", "Four investigators", "The person", "Decisions", "The numbers", "What went wrong", "How it is built", "Your turn"] as const
export const LAST = CHAPTERS.length - 1

const BASE: State = {
  px: 9.3, py: 1.25, pz: 4.6, tx: 2.9, ty: 1.0, tz: 0, fov: 30, sx: 0.17, sy: 0, dist: 0, key: 1, wall: 1,
  xray: 0, env: 0, equip: 0, proc: 0, hist: 0, wait: 0, ok: 0, peel: 0, crater: 0, dust: 0, run: 0, shade: 0, blur: 0, focus: 1, tunnel: 0, explode: 0, plant: 0, day: 1,
}

/** Desktop keys. A channel a key leaves out keeps the value of the key before it. */
const STORY_KEYS: Key[] = [
  // 0: head-on and low; the front of the car is wet, its rear still waits for the guns
  { at: 0, px: 7.7, py: 0.95, pz: 1.75, tx: 2.3, ty: 1.17, tz: -0.2, fov: 36, sx: 0.2, dist: -0.6, blur: 0.4, focus: 0.68 },
  { at: 0.45, px: 7.5, py: 1.1, pz: 2.1, dist: -0.45 },
  // 1: down to the hood, until the orange peel shows
  { at: 0.95, px: 6.6, py: 2.15, pz: 1.7, tx: 4.3, ty: 1.35, tz: 0.15, fov: 26, sx: -0.16, dist: 0, peel: 1, blur: 0.6, focus: 1 },
  { at: 1.5, px: 6.2, py: 2.0, pz: 1.45, peel: 1 },
  // the hall goes dark first, then the X-ray runs: lines of light need a dark room
  { at: 1.6, day: 1, xray: 0 },
  { at: 1.82, day: 0, xray: 0.12 },
  // 2: the X-ray; the camera slides along the booth while each specialist has its turn
  { at: 1.95, px: 5.6, py: 2.7, pz: 9.0, tx: 2.6, ty: 1.45, tz: 0, fov: 36, sx: 0.18, peel: 0, blur: 0, xray: 0.75, key: 0.6, wall: 0.5 },
  { at: 2.05, xray: 1, env: 1 },
  { at: 2.22, env: 1 },
  { at: 2.28, px: 2.4, pz: 6.6, tx: 0.2, env: 0, equip: 1 },
  { at: 2.42, equip: 1 },
  { at: 2.48, px: 1.4, pz: 8.8, tx: 1.8, ty: 1.9, equip: 0, proc: 1 },
  { at: 2.62, proc: 1 },
  { at: 2.68, px: 0.2, pz: 9.4, tx: 2.2, ty: 1.4, proc: 0, hist: 1 },
  { at: 2.82, hist: 1, xray: 1 },
  // 3: the line is stopped; yellow until a person approves, then the car is solid and moves on
  { at: 3.0, px: 10.6, py: 1.75, pz: 4.3, tx: 3.9, ty: 1.35, fov: 34, sx: -0.18, hist: 0, xray: 0.9, wait: 1, key: 0.45, wall: 0.35 },
  { at: 3.38, px: 10.2, pz: 4.6, xray: 0.85, wait: 1, ok: 0, dist: 0 },
  { at: 3.46, xray: 0, wait: 0, ok: 1, key: 0.22, wall: 0.2 },
  { at: 3.62, ok: 1, dist: 1.2 },
  // the approval is given, the text has gone: daylight returns
  { at: 3.7, day: 0, key: 0.22, wall: 0.2 },
  // 4: over the booth into the aisle, past the neighbour's four windows
  { at: 3.84, px: 4, py: 8.2, pz: 0.5, tx: 1, ty: 1.2, tz: -5, fov: 40, sx: 0, ok: 0, dist: 4, plant: 1, day: 0.75, key: 1, wall: 1 },
  { at: 3.92, px: -0.5, py: 6.2, pz: -3.4, tz: -6.5, tx: -0.5, dist: 5.2, day: 1 },
  { at: 4.0, px: -4.6, py: 1.75, pz: -2.95, tx: -1.7, ty: 1.35, tz: -7.6, fov: 48, sx: 0.12, dist: 6, plant: 1 },
  { at: 4.6, px: 4.2, tx: 6.4, dist: 7.5 },
  // 5: the inspection tunnel
  { at: 4.74, px: 8.5, py: 5.5, pz: -2.95, tx: 11, ty: 1, tz: -3, dist: 9 },
  { at: 4.84, px: 13, py: 6.5, pz: 1, tx: 14, ty: 1, tz: 0, fov: 42, sx: 0, tunnel: 0.6, dist: 10.5, plant: 0 },
  { at: 5.0, px: 21.2, py: 1.75, pz: 1.45, tx: 14.8, ty: 1.25, tz: -0.1, fov: 40, sx: 0.23, dist: 12, tunnel: 1, key: 0.6, wall: 0.4 },
  { at: 5.55, px: 20.2, pz: 1.55 },
  // 6: the rework bay
  { at: 6.0, px: 36, py: 1.75, pz: 3.7, tx: 34, ty: 1.3, tz: 0, fov: 34, sx: -0.17, crater: 1, dust: 1, dist: 15, tunnel: 0.35 },
  { at: 6.55, px: 35.4, pz: 4 },
  // 7: the booth in layers
  { at: 7.0, px: 14.5, py: 7.6, pz: 15.5, tx: 1, ty: 3.1, tz: 0, fov: 34, sx: 0.17, crater: 0, dust: 0, dist: 18, tunnel: 0, explode: 1, key: 1, wall: 1 },
  { at: 7.55, px: 12.5, pz: 17, explode: 1 },
  // 8: over all nine booths
  { at: 8.0, px: 39, py: 27, pz: 9, tx: -7, ty: 0, tz: -0.5, fov: 34, sx: 0.215, sy: 0, dist: 24, explode: 0, plant: 1 },
]

/** Phones: the subject sits in the upper half and the text below it, so every key is pulled back and lifted. */
const phone = (s: State): State => {
  const pull = s.tz < -6 ? 1 : 1.32 // the aisle in chapter 4 has a wall behind the camera
  return {
    ...s,
    px: s.tx + (s.px - s.tx) * pull,
    py: s.ty + (s.py - s.ty) * pull,
    pz: s.tz + (s.pz - s.tz) * pull,
    fov: s.fov * 1.3,
    sx: 0,
    sy: -0.2,
  }
}

function fill(keys: Key[]): { at: number; state: State }[] {
  let prev = BASE
  return keys.map(({ at, ...rest }) => {
    prev = { ...prev, ...rest }
    return { at, state: prev }
  })
}

type Track = { x: number[]; y: Float64Array[]; m: Float64Array[] }

/**
 * Monotone cubic interpolation (Fritsch-Carlson) per channel: smooth through a moving key, a real stop where two
 * keys hold the same value, and never past either key, so the camera cannot overshoot through a wall.
 */
function track(keys: { at: number; state: State }[]): Track {
  const x = keys.map((k) => k.at)
  const y: Float64Array[] = []
  const m: Float64Array[] = []
  for (const c of CHANNELS) {
    const v = Float64Array.from(keys, (k) => k.state[c])
    const d = Array.from({ length: v.length - 1 }, (_, i) => (v[i + 1] - v[i]) / (x[i + 1] - x[i]))
    const t = new Float64Array(v.length)
    for (let i = 1; i < v.length - 1; i++) {
      if (d[i - 1] * d[i] <= 0) continue
      const h0 = x[i] - x[i - 1]
      const h1 = x[i + 1] - x[i]
      t[i] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i])
    }
    y.push(v)
    m.push(t)
  }
  return { x, y, m }
}

const DESKTOP = track(fill(STORY_KEYS))
const PHONE = track(fill(STORY_KEYS).map((k) => ({ at: k.at, state: phone(k.state) })))

/** The world's state at a fractional chapter (0 = top of Home, 8 = the demo). */
export function storyState(progress: number, narrow = false): State {
  const { x, y, m } = narrow ? PHONE : DESKTOP
  const p = Math.min(x[x.length - 1], Math.max(x[0], progress))
  let i = 0
  while (i < x.length - 2 && p >= x[i + 1]) i++
  const h = x[i + 1] - x[i]
  const u = (p - x[i]) / h
  const u2 = u * u
  const u3 = u2 * u
  const out = {} as State
  CHANNELS.forEach((c, k) => {
    out[c] =
      (2 * u3 - 3 * u2 + 1) * y[k][i] + (u3 - 2 * u2 + u) * h * m[k][i] + (3 * u2 - 2 * u3) * y[k][i + 1] + (u3 - u2) * h * m[k][i + 1]
  })
  return out
}

/** Which chapters are told in daylight; their text is dark ink, the others' is light. */
export const LIT = CHAPTERS.map((_, i) => i !== 2 && i !== 3)

/** One place in the building per app page (the plan's "Path through the app"). */
const at = (s: Partial<State>): State => ({ ...BASE, sx: 0.21, sy: -0.31, day: 0, ...s })
export const PLACES = {
  control: at({ day: 1, px: 36, py: 21, pz: 12, tx: -8, ty: 0, tz: 0, fov: 30, plant: 1, sy: -0.2 }),
  investigation: at({ px: 6.4, py: 2.5, pz: 8.2, tx: 1.8, ty: 1.35, fov: 30, xray: 1, env: 0.7, equip: 0.7, key: 0.6, wall: 0.5 }),
  review: at({ day: 1, px: 10.6, py: 1.8, pz: 4.6, tx: 4.2, ty: 1.4, fov: 32, wait: 1, key: 0.5, wall: 0.5 }),
  tickets: at({ day: 1, px: 13.2, py: 1.6, pz: 4.4, tx: 6.6, ty: 1.2, fov: 32, ok: 1, dist: 3 }),
  workflows: at({ px: 7.5, py: 4.4, pz: 4.2, tx: 1.5, ty: 2.6, tz: -1.6, fov: 34, xray: 1, proc: 1, key: 0.6, wall: 0.6 }),
  graph: at({ px: -4.8, py: 4.3, pz: 4.6, tx: 1.5, ty: 2.4, tz: -1.6, fov: 34, xray: 1, proc: 1, hist: 0.6, key: 0.6, wall: 0.6 }),
  retrieval: at({ day: 1, px: 0.5, py: 2.0, pz: -2.95, tx: 4.6, ty: 1.4, tz: -7.8, fov: 46, plant: 1, dist: 6 }),
  observability: at({ day: 1, px: 21, py: 1.8, pz: 1.4, tx: 14.8, ty: 1.4, fov: 40, tunnel: 1, dist: 12, key: 0.6, wall: 0.4 }),
  compare: at({ day: 1, px: 15, py: 6.5, pz: 0.2, tx: 3, ty: 0.6, tz: -4.4, fov: 38, plant: 1 }),
} satisfies Record<string, State>
export type Place = keyof typeof PLACES

export function placeState(place: Place, narrow = false): State {
  return narrow ? { ...phone(PLACES[place]), sy: -0.36 } : PLACES[place]
}

/** Moves every channel of `cur` toward `goal` (exponential damping); returns true while something still moves. */
export function damp(cur: State, goal: State, rate: number, dt: number): boolean {
  const k = 1 - Math.exp(-rate * dt)
  let moving = false
  for (const c of CHANNELS) {
    const d = goal[c] - cur[c]
    if (Math.abs(d) < 1e-3) {
      cur[c] = goal[c]
      continue
    }
    cur[c] += d * k
    moving = true
  }
  return moving
}

/**
 * Fractional chapter for a scroll position. `tops` are the sections' offsets from the top of the page; the last
 * chapter ends the story, so everything below its top stays at LAST.
 */
export function progressAt(scrollY: number, tops: number[]): number {
  if (!tops.length || scrollY <= tops[0]) return 0
  for (let i = 0; i < tops.length - 1; i++) {
    if (scrollY < tops[i + 1]) return i + (scrollY - tops[i]) / (tops[i + 1] - tops[i])
  }
  return tops.length - 1
}
