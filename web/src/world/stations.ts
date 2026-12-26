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
  "fail", // red: rejected, or the run failed
  "log", // the tool log of the second window fills
  "doubt", // the gauge of the fourth window rises, and stops too low
  "lap", // how many more bodies have come through since the first defect
  "spot", // the returning defect: one patch on the hood
  "peel", // defects in the clearcoat: orange peel,
  "crater", // fisheye craters,
  "dust", // dust under the clear,
  "run", // runs down the sides,
  "shade", // a front end in another shade of the colour
  "blur", // how much of the picture is out of focus
  "focus", // where it is sharp, as a share of the way to the target
  "tunnel", // inspection lights
  "mend", // the rework panel: 0 craters, then sanded, resprayed, 1 whole again
  "chart", // the tunnel's light bars: 0 in their arches, 1 as the results
  "explode", // the booth in layers, one after the other
  "plant", // the other eight booths
  "flow", // the plant runs: cars move along all lines and every booth paints
  "signs", // each booth's state as a frame on the floor round it (the control room)
  "day", // 1: the hall is daylit (production); 0: dark (agents are investigating)
] as const
export type Channel = (typeof CHANNELS)[number]
export type State = Record<Channel, number>
/** One moment of the story. `phone` changes it for narrow screens, after phoneOf() has made room for the text. */
export type Key = { at: number; phone?: Partial<State> } & Partial<State>

export const CHAPTERS = ["Opening", "The problem", "Four investigators", "The person", "Decisions", "The numbers", "What went wrong", "How it is built", "Your turn"] as const
export const LAST = CHAPTERS.length - 1

const BASE: State = {
  px: 9.3, py: 1.25, pz: 4.6, tx: 2.9, ty: 1.0, tz: 0, fov: 30, sx: 0.17, sy: 0, dist: 0, key: 1, wall: 1,
  xray: 0, env: 0, equip: 0, proc: 0, hist: 0, wait: 0, ok: 0, fail: 0, log: 0, doubt: 0, lap: 0, spot: 0, peel: 0, crater: 0, dust: 0, run: 0, shade: 0, blur: 0, focus: 1, tunnel: 0, mend: 0, chart: 0, explode: 0, plant: 0, flow: 0, signs: 0, day: 1,
}

/** In the aisle, in front of one of the neighbour's four windows. */
const WINDOW = (i: number): Partial<State> => ({ px: -4.2 + i * 3, py: 1.75, pz: -3.0, tx: -3.5 + i * 3, ty: 1.66, tz: -7.25, fov: 38, sx: 0.215 })

/** On a phone the same window fills the width, above the text. */
const PHONE_WINDOW: Partial<State> = { fov: 64, sy: -0.285 }

/** The barrier hangs low in the picture: a little higher on a phone, clear of the text. */
const GATE: Partial<State> = { sy: -0.27 }

/** The results and the booth in layers are taller than a phone's picture: seen from further away there. */
const CHART: Partial<State> = { px: 14.9, py: 2.6, pz: 17, tx: 14.75, ty: 2.75, fov: 44, sy: -0.29 }
const APART: Partial<State> = { px: 13, py: 8.5, pz: 24, tx: 1, ty: 3.6, fov: 46, sy: -0.28 }

/** Desktop keys. A channel a key leaves out keeps the value of the key before it. */
const STORY_KEYS: Key[] = [
  // 0: head-on and low; the front of the car is wet, its rear still waits for the guns
  { at: 0, px: 7.7, py: 0.95, pz: 1.75, tx: 2.3, ty: 1.17, tz: -0.2, fov: 36, sx: 0.2, dist: -0.6, blur: 0.4, focus: 0.68 },
  { at: 0.45, px: 7.5, py: 1.1, pz: 2.1, dist: -0.45 },
  // 1: down to the hood, until the orange peel shows
  { at: 0.95, px: 6.5, py: 2.3, pz: 1.75, tx: 4.3, ty: 1.35, tz: 0.15, fov: 28, sx: -0.18, dist: 0, spot: 1, blur: 0.6, focus: 1 },
  // the next bodies come through, and the defect is there again, in the same place
  { at: 1.1, lap: 0 },
  { at: 1.27, lap: 1 },
  { at: 1.32, lap: 1 },
  { at: 1.5, px: 6.3, py: 2.45, pz: 1.7, lap: 2, spot: 1 },
  // the hall goes dark first, then the X-ray runs: lines of light need a dark room
  { at: 1.6, day: 1, xray: 0 },
  { at: 1.82, day: 0, xray: 0.12 },
  // 2: the X-ray. Each specialist has its own view: the air along the whole booth, one gun, the paint lines, past cars
  { at: 1.95, px: 9.4, py: 2.3, pz: 5.4, tx: 2.0, ty: 1.55, tz: 0, fov: 40, sx: 0.19, spot: 0, blur: 0, xray: 0.75, key: 0.6, wall: 0.5 },
  { at: 2.05, xray: 1, env: 1 },
  { at: 2.17, px: 8.9, pz: 5.8, env: 1 },
  { at: 2.25, px: 2.0, py: 1.75, pz: 5.1, tx: -0.5, ty: 1.35, tz: 1.0, fov: 32, env: 0, equip: 1 },
  { at: 2.36, px: 1.6, pz: 4.9, equip: 1 },
  { at: 2.45, px: 5.2, py: 1.7, pz: 3.3, tx: 0.6, ty: 2.55, tz: -2.3, fov: 42, equip: 0, proc: 1 },
  { at: 2.56, px: 4.4, proc: 1 },
  { at: 2.65, px: 9.4, py: 5.6, pz: 6.8, tx: 3.4, ty: 0.6, tz: -4.2, fov: 40, sx: 0.15, proc: 0, hist: 0.12 },
  { at: 2.8, px: 9.2, hist: 1, xray: 1 },
  { at: 2.86, hist: 1 },
  // 3: low in front of the gate, with the car waiting behind it. It closes when a person is needed; after the approval the car is solid and moves on
  { at: 3.0, px: 11.4, py: 1.95, pz: 3.1, tx: 3.9, ty: 1.2, tz: 0, fov: 32, sx: -0.2, hist: 0, xray: 0.92, wait: 0, key: 0.45, wall: 0.35, phone: GATE },
  { at: 3.17, wait: 0, phone: GATE },
  { at: 3.29, px: 10.9, py: 1.7, pz: 2.7, wait: 1, phone: GATE },
  { at: 3.4, xray: 0.85, wait: 1, ok: 0, dist: 0, phone: GATE },
  { at: 3.55, xray: 0, wait: 0, ok: 1, key: 0.22, wall: 0.2, phone: GATE },
  { at: 3.64, ok: 1, dist: 1.2, phone: GATE },
  // the approval is given, the text has gone: daylight returns
  { at: 3.7, px: 10.6, py: 2.1, pz: 2.5, day: 0, key: 0.22, wall: 0.2, dist: 1.6 },
  { at: 3.77, px: 9, py: 6, pz: 1.6, tx: 2.8, ty: 1.3, tz: -2.2, fov: 37, sx: -0.09, day: 0.3, dist: 2.8 },
  // 4: over the booth into the aisle, past the neighbour's four windows
  { at: 3.84, px: 4, py: 8.2, pz: 0.5, tx: 1, ty: 1.2, tz: -5, fov: 40, sx: 0, ok: 0, dist: 4, plant: 1, day: 0.75, key: 1, wall: 1 },
  { at: 3.92, px: -0.5, py: 6.2, pz: -3.4, tz: -6.5, tx: -0.5, dist: 6.8, day: 1 },
  { at: 4.0, ...WINDOW(0), dist: 7.7, plant: 1, key: 0.62, wall: 0.55, phone: PHONE_WINDOW },
  { at: 4.11, ...WINDOW(0), log: 0, phone: PHONE_WINDOW },
  { at: 4.19, ...WINDOW(1), phone: PHONE_WINDOW },
  { at: 4.26, log: 1, phone: PHONE_WINDOW },
  { at: 4.31, ...WINDOW(1), log: 1, phone: PHONE_WINDOW },
  { at: 4.39, ...WINDOW(2), phone: PHONE_WINDOW },
  { at: 4.5, ...WINDOW(2), doubt: 0, phone: PHONE_WINDOW },
  { at: 4.58, ...WINDOW(3), phone: PHONE_WINDOW },
  { at: 4.68, ...WINDOW(3), doubt: 1, phone: PHONE_WINDOW },
  { at: 4.75, ...WINDOW(3), dist: 7.7, phone: PHONE_WINDOW },
  { at: 4.86, px: 8.4, py: 2.2, pz: -4.6, tx: 14, ty: 1.5, tz: -0.8, fov: 44, sx: 0.12, dist: 8.6, tunnel: 0.7, plant: 1, phone: { tx: 11 } },
  { at: 4.95, px: 16, py: 2.3, pz: -6.9, tx: 16.4, ty: 1.4, tz: 0, sx: 0.1, dist: 10.6, tunnel: 1, plant: 0.6, key: 0.8, wall: 0.7, phone: { pz: -6.9 } },
  { at: 5.04, px: 24, py: 1.95, pz: -3.6, tx: 15.8, ty: 1.3, fov: 40, sx: 0.2, dist: 12, plant: 0, key: 0.6, wall: 0.4 },
  { at: 5.12, px: 22.8, py: 1.9, pz: 3.6, tx: 15, ty: 1.4, chart: 0, doubt: 0, log: 0 },
  // the arches open and their light bars lie down as the results, over the car
  { at: 5.28, px: 15.9, py: 2.2, pz: 13, tx: 15.5, ty: 2.5, tz: 0, fov: 29, sx: 0.185, tunnel: 0.4, chart: 1, phone: CHART },
  { at: 5.66, px: 15.1, chart: 1, phone: CHART },
  // 6: the rework bay, in sight before the results have gone
  { at: 5.8, px: 26.5, py: 2.3, pz: 10.5, tx: 30.5, ty: 1.5, fov: 34, sx: 0, chart: 1, dist: 13.5, phone: { px: 29, tx: 33, sy: -0.24 } },
  { at: 6.0, px: 36.5, py: 1.85, pz: 5, tx: 33.75, ty: 1.35, tz: 0, fov: 34, sx: -0.17, crater: 1, dust: 1, mend: 0, dist: 15, tunnel: 0.35, chart: 0, phone: { sy: -0.28 } },
  { at: 6.1, mend: 0 },
  { at: 6.27, mend: 0.33, crater: 1, dust: 1 },
  { at: 6.44, mend: 0.7, crater: 0, dust: 0 },
  { at: 6.62, px: 35.8, pz: 5.2, mend: 1, phone: { sy: -0.28 } },
  // 7: the booth in layers
  { at: 6.92, px: 11, py: 6.2, pz: 15.5, tx: 0.6, ty: 3.7, tz: 0, fov: 38, sx: 0.2, dist: 18, tunnel: 0, explode: 0, key: 1, wall: 1, phone: APART },
  { at: 7.02, explode: 0, phone: APART },
  { at: 7.55, px: 8.6, pz: 17, explode: 1, phone: APART },
  { at: 7.68, explode: 1, phone: APART },
  // 8: over all nine booths. The others come out of the haze once the camera is above the front row, which would hide the booth
  { at: 7.82, px: 21, py: 14.7, pz: 13.8, tx: -2.4, ty: 2.2, tz: -0.2, fov: 36.4, sx: 0.206, dist: 20.5, explode: 0.55, plant: 0, flow: 0, phone: { sy: -0.24 } },
  { at: 8.0, px: 39, py: 27, pz: 9, tx: -7, ty: 0, tz: -0.5, fov: 34, sx: 0.215, sy: 0, dist: 24, explode: 0, plant: 1, flow: 1 },
]

/** Phones: the subject sits in the upper half and the text below it, so every key is pulled back and lifted. */
const phoneOf = (s: State): State => {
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

function fill(keys: Key[], narrow = false): { at: number; state: State }[] {
  let prev = BASE
  return keys.map(({ at, phone, ...rest }) => {
    prev = { ...prev, ...rest }
    return { at, state: narrow ? { ...phoneOf(prev), ...phone } : prev }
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
const PHONE = track(fill(STORY_KEYS, true))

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

/** How far each of the booth's six layers has come out (0 to 1): they leave one after the other, from the top down. */
export const layers = (explode: number) =>
  [0, 1, 2, 3, 4, 5].map((i) => {
    const t = Math.min(1, Math.max(0, explode * 6 - i))
    return t * t * (3 - 2 * t)
  })
/** The layer on its way out: the one the page names. */
export const layerNow = (explode: number) => (explode <= 0.01 ? -1 : Math.min(5, Math.floor(explode * 6)))

/** Which chapters are told in daylight; their text is dark ink, the others' is light. */
export const LIT = CHAPTERS.map((_, i) => i !== 2 && i !== 3)

/** One place in the building per app page (the plan's "Path through the app"). */
const at = (s: Partial<State>): State => ({ ...BASE, sx: 0.21, sy: -0.31, day: 0, ...s })
export const PLACES = {
  control: at({ day: 1, px: 40, py: 40, pz: 5, tx: -12.5, ty: 0, tz: 0, fov: 34, sx: 0.2, sy: -0.03, dist: 24, plant: 1, flow: 1, signs: 1 }),
  booth: at({ day: 1, px: 10.2, py: 2.7, pz: 6.6, tx: 1.5, ty: 1.35, tz: 0, fov: 36, sx: -0.075, sy: 0.02 }),
  investigation: at({ px: 6.4, py: 2.5, pz: 8.2, tx: 1.8, ty: 1.35, fov: 30, xray: 1, env: 0.7, equip: 0.7, key: 0.6, wall: 0.5 }),
  review: at({ day: 1, px: 10.6, py: 1.8, pz: 4.6, tx: 4.2, ty: 1.4, fov: 32, wait: 1, key: 0.5, wall: 0.5 }),
  tickets: at({ day: 1, px: 13.2, py: 1.6, pz: 4.4, tx: 6.6, ty: 1.2, fov: 32, ok: 1, dist: 3 }),
  workflows: at({ px: 7.5, py: 4.4, pz: 4.2, tx: 1.5, ty: 2.6, tz: -1.6, fov: 34, xray: 1, proc: 1, key: 0.6, wall: 0.6 }),
  graph: at({ px: 36, py: 32, pz: 20, tx: -12.5, ty: 3, tz: -1, fov: 35, sx: 0.215, sy: 0.07, dist: 24, plant: 1, key: 0.3, wall: 0.3 }),
  retrieval: at({ day: 1, px: 0.5, py: 2.0, pz: -2.95, tx: 4.6, ty: 1.4, tz: -7.8, fov: 46, plant: 1, dist: 6 }),
  observability: at({ day: 1, px: 21, py: 1.8, pz: 1.4, tx: 14.8, ty: 1.4, fov: 40, tunnel: 1, dist: 12, key: 0.6, wall: 0.4 }),
  compare: at({ day: 1, px: 25, py: 17, pz: -1, tx: -7, ty: 0, tz: -4.5, fov: 30, sx: 0.25, sy: -0.27, dist: 24, plant: 1 }),
} satisfies Record<string, State>
export type Place = keyof typeof PLACES

export function placeState(place: Place, narrow = false): State {
  return narrow ? { ...phoneOf(PLACES[place]), sy: -0.36 } : PLACES[place]
}

// ---------------------------------------------------------------- one investigation (lib/case.ts says where it stands)

/** What a specialist looks at in the booth: its air, its robots, its paint lines, the cars before this one. */
export type Focus = "env" | "equip" | "proc" | "hist"
export type Moment = "report" | "evidence" | "challenge" | "waiting" | "approved" | "rejected" | "closed" | "failed"
export type CaseView = { moment: Moment; defect: string | null; busy: Focus[]; done: Focus[]; focus: Focus | null }

/** The specialists' own views, as in chapter 3 of the story. */
const LOOK_AT: Record<Focus, Partial<State>> = {
  env: { px: 9.4, py: 2.3, pz: 5.4, tx: 2, ty: 1.55, tz: 0, fov: 40 },
  equip: { px: 2, py: 1.75, pz: 5.1, tx: -0.5, ty: 1.35, tz: 1, fov: 32 },
  proc: { px: 5.2, py: 1.7, pz: 3.3, tx: 0.6, ty: 2.55, tz: -2.3, fov: 42 },
  hist: { px: 9.2, py: 5.6, pz: 6.8, tx: 3.4, ty: 0.6, tz: -4.2, fov: 40 },
}
const GATE_VIEW: Partial<State> = { px: 10.9, py: 1.7, pz: 2.7, tx: 3.9, ty: 1.2, tz: 0, fov: 32 }

/** The defect on the car, where the paint can show it. Uneven coverage has no shape of its own in the paint shader. */
const DEFECT: Record<string, Partial<State>> = {
  orange_peel: { peel: 0.7, spot: 1 },
  runs_sags: { run: 1 },
  dust_inclusion: { dust: 1 },
  fisheye_craters: { crater: 1 },
  color_mismatch: { shade: 1 },
}

const MOMENTS: Record<Moment, Partial<State>> = {
  report: { px: 7.4, py: 2.1, pz: 3.3, tx: 3.7, ty: 1.15, fov: 32, key: 0.75, wall: 0.7 },
  evidence: { px: 7.6, py: 2.4, pz: 6.6, tx: 1.9, ty: 1.4, fov: 36, xray: 1, key: 0.6, wall: 0.5 },
  challenge: { px: 7.2, py: 1.9, pz: 4.4, tx: 2.9, ty: 1.2, fov: 32, xray: 1, key: 0.5, wall: 0.45 },
  waiting: { ...GATE_VIEW, xray: 0.85, wait: 1, key: 0.45, wall: 0.35 },
  // solid again: in daylight, because production goes on. Only an approval lights the green lamp
  approved: { px: 12.4, py: 1.7, pz: 4, tx: 6, ty: 1.2, tz: 0, fov: 34, ok: 1, day: 1, dist: 3 },
  rejected: { ...GATE_VIEW, fail: 1, day: 1, key: 0.7, wall: 0.6 },
  closed: { px: 12.4, py: 1.7, pz: 4, tx: 6, ty: 1.2, tz: 0, fov: 34, day: 1, dist: 3 },
  failed: { px: 7.2, py: 1.9, pz: 4.4, tx: 2.9, ty: 1.2, fov: 32, xray: 1, fail: 1, key: 0.4, wall: 0.3 },
}

/** The booth of one investigation: solid when the report arrives, X-ray while agents work, solid when a person has decided. */
export function caseState(c: CaseView, narrow = false): State {
  const s = at({ ...(c.defect ? DEFECT[c.defect] : {}), ...MOMENTS[c.moment] })
  if (s.xray > 0.5) {
    for (const f of c.done) s[f] = 0.4
    for (const f of c.busy) s[f] = 1
    if (c.focus) {
      for (const f of ["env", "equip", "proc", "hist"] as const) s[f] = f === c.focus ? 1 : 0
      Object.assign(s, LOOK_AT[c.focus], { wait: 0 })
    }
  }
  return narrow ? { ...phoneOf(s), sy: -0.33 } : { ...s, sx: 0.24, sy: -0.24 }
}
/** Which tone the page has at that moment: dark only while agents work or wait for a person (DESIGN.md, "Two tones"). */
export const caseLit = (m: Moment) => MOMENTS[m].day === 1

// ---------------------------------------------------------------- the nine booths, for the scenarios

export const BOOTH_X = [-31, -15, 1] // primer, base, clearcoat
export const LINE_Z = 9 // metres between paint lines
export const LINES = [LINE_Z, 0, -LINE_Z] // PAINT-LINE-01 is nearest the high camera
/** Where a booth stands ("BOOTH-05": the second booth of the second line). */
export function boothPlace(id: string): { x: number; z: number } | null {
  const n = Number(/^BOOTH-0([1-9])$/.exec(id)?.[1]) - 1
  return Number.isNaN(n) ? null : { x: BOOTH_X[n % 3], z: LINES[Math.floor(n / 3)] }
}

/** Over the plant: leaning toward the chosen booth, or (`dive`) on the way down into it. */
export function plantState(booth: string | null, dive: boolean, narrow = false): State {
  const s = storyState(LAST, narrow)
  if (narrow) s.sy -= 0.07 // clear of the text below
  const b = booth ? boothPlace(booth) : null
  if (!b) return s
  if (dive) return { ...s, px: b.x + 15, py: 13.5, pz: b.z + 5, tx: b.x, ty: 1, tz: b.z, fov: narrow ? 48 : 36, sx: 0, sy: 0 }
  const k = 0.14
  return { ...s, px: s.px + (b.x - s.tx) * k * 0.6, tx: s.tx + (b.x - s.tx) * k, tz: s.tz + (b.z - s.tz) * k, pz: s.pz + (b.z - s.tz) * k * 0.6 }
}

/** The control room: the whole plant, leaning toward the booth that is selected. */
export function controlState(booth: string | null, narrow = false): State {
  const s = placeState("control", narrow)
  const b = booth ? boothPlace(booth) : null
  if (!b) return s
  const k = 0.1
  return { ...s, px: s.px + (b.x - s.tx) * k * 0.6, tx: s.tx + (b.x - s.tx) * k, tz: s.tz + (b.z - s.tz) * k, pz: s.pz + (b.z - s.tz) * k * 0.6 }
}

/** The knowledge graph: the plant at night. `turn` is how far the reader has dragged the camera round it, in radians. */
export function graphState(turn: number, narrow = false): State {
  const s = { ...placeState("graph", narrow) }
  const [dx, dz] = [s.px - s.tx, s.pz - s.tz]
  return { ...s, px: s.tx + dx * Math.cos(turn) - dz * Math.sin(turn), pz: s.tz + dx * Math.sin(turn) + dz * Math.cos(turn) }
}

/** The close-up of one booth, from four places. */
export const BOOTH_VIEWS = {
  front: {},
  side: { px: 1.4, py: 1.9, pz: 9.6, tx: 1, ty: 1.35, tz: 0, fov: 38 },
  guns: { px: 3.4, py: 2.1, pz: 3.5, tx: -0.3, ty: 1.35, tz: 0.35, fov: 36 },
  above: { px: 9.5, py: 15.5, pz: 3, tx: 0.8, ty: 0.6, tz: 0, fov: 34 },
} satisfies Record<string, Partial<State>>
export type BoothView = keyof typeof BOOTH_VIEWS

/** `turn`: how far the reader has dragged the camera round the car, in radians, sideways and up. */
export function closeUp(view: BoothView, turn: { x: number; y: number }, narrow = false): State {
  const s: State = { ...PLACES.booth, ...BOOTH_VIEWS[view] }
  const [dx, dy, dz] = [s.px - s.tx, s.py - s.ty, s.pz - s.tz]
  const flat = Math.hypot(dx, dz)
  const far = Math.hypot(flat, dy)
  const round = Math.atan2(dz, dx) + turn.x
  const up = Math.min(1.35, Math.max(0.04, Math.atan2(dy, flat) + turn.y))
  Object.assign(s, { px: s.tx + far * Math.cos(up) * Math.cos(round), py: s.ty + far * Math.sin(up), pz: s.tz + far * Math.cos(up) * Math.sin(round) })
  // the booth's back wall and its neighbour stand behind it: the camera stays on the open side
  s.pz = Math.max(s.pz, -1.6)
  return narrow ? { ...phoneOf(s), sy: -0.09 } : s
}

/**
 * The flight from the plant into a booth, `t` from 0 to 1, in the axes of that booth. Every booth is the same model and only
 * one is drawn in full: at SWAP the detailed one takes the chosen one's place. By then the others are gone in the haze, and
 * the camera is still so high that it looks in from above, where both look the same.
 */
export const SWAP = 0.66
export const flown = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
export function flightState(from: State, to: State, t: number): State {
  const e = flown(t)
  const over = 1 - (1 - e) ** 2.2 // first over the booth, then down: the camera never passes low through the booths before it
  const s = { ...from }
  for (const c of CHANNELS) s[c] = from[c] + (to[c] - from[c]) * (c === "px" || c === "pz" || c === "tx" || c === "tz" ? over : e)
  s.signs = from.signs * Math.max(0, 1 - e / 0.3)
  s.plant = e < SWAP ? Math.max(0.03, from.plant * (1 - e / (SWAP - 0.06))) : 0
  s.dist = e < SWAP ? from.dist : to.dist // build.ts keeps the cars where they are (`swap`)
  return s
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
