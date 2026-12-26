import {
  abs, cameraPosition, cameraViewMatrix, dot, exp, float, floor, fract, fwidth, length, log2, max, mix, normalGeometry, normalWorld,
  positionGeometry, positionWorld, pow, reflect, round, select, sign, sin, smoothstep, step, texture, uniform, vec2, vec3, vertexColor,
} from "three/tsl"
import { Color, DoubleSide, MeshPhysicalNodeMaterial, Vector3, type DataTexture, type Node } from "three/webgpu"
import { tokenColor } from "@/lib/three-colors"
import { LINE_Z } from "./stations"
import { caustics, fresnel } from "./surface"

// The shared shader values, and the materials that read them. Colours come from the CSS tokens (index.css), so the
// scene and the interface cannot drift apart.

export type F = Node<"float">
export type V2 = Node<"vec2">
export type V3 = Node<"vec3">

export const u = {
  time: uniform(0),
  phase: uniform(0), // of the guns' stroke, and how fast it runs (cycles per second)
  rate: uniform(0),
  stroke: uniform(0), // 0 low, 1 high
  spray: uniform(0),
  sharpAt: uniform(5), // the camera's focus: distance and depth in metres, and how soft the rest is
  sharpRange: uniform(4),
  blur: uniform(0),
  shafts: uniform(1), // how far the lamps' light shows in the air
  key: uniform(1),
  wall: uniform(1),
  sweep: uniform(-20),
  tunnel: uniform(0),
  studio: uniform(0), // the arches have opened: one wide soft light over the car instead of their eight tubes
  xray: uniform(0),
  plan: uniform(0), // 1: the X-ray's lines are ink on the daylit hall, a drawing of the booth
  day: uniform(1),
  peel: uniform(0),
  spot: uniform(0),
  mend: uniform(0),
  found: uniform(0), // how often it has come back
  crater: uniform(0),
  dust: uniform(0),
  run: uniform(0),
  shade: uniform(0),
  scan: uniform(-20), // where the measuring frame of the neighbour booth stands
  coat: uniform(0), // the close-up of a primer or base booth: how many metres earlier in the line it stands
  fog: uniform(0.012), // the hall's haze: how dense, its colour, and how far it hides the rest of the plant
  fogColor: uniform(new Color()),
  veil: uniform(1),
  focus: uniform(new Vector3()), // x and z of the booth that stays out of the haze (0, 0: the detailed one); z: 1 on a flight into it
  open: uniform(0), // the booths' ceilings dissolve, so that you look in from above
  env: uniform(0),
  equip: uniform(0),
  proc: uniform(0),
  hist: uniform(0),
  calm: uniform(0), // the X-ray of the booth steps back, so that the cars stand out
}

export const colors = () => ({
  face: tokenColor("--paint-face"),
  flop: tokenColor("--paint-flop"), ink: tokenColor("--paint-ink"),
  glow: tokenColor("--paint-glow"),
  agent: tokenColor("--st-run"),
  wait: tokenColor("--st-wait"),
  ok: tokenColor("--st-ok"),
  fail: tokenColor("--st-fail"),
  ground: tokenColor("--background"),
  light: tokenColor("--foreground"),
  day: new Color(0.6, 0.615, 0.625), // the daylit hall, before tone mapping; --day-hall in index.css is its colour on screen
})

export const GUN_X = -0.4 // the clearcoat guns (kin.js, P.side.x)
export const CEILING = 3.45
export const HALF_W = 2.5
export const SPOT = [1.45, 0.34] // the returning defect: x along the body, z across it
export const BAY = 12 / 7 // width of one wall bay (scripts/models/blender/booth.py)

/** 1 where the surface is still solid; the X-ray runs along the booth, with a ragged edge. Other lines stay solid. */
export function solidMask(): { solid: Node<"bool">; edge: F } {
  const front = mix(u.plan.mul(-30).sub(10), float(15), u.xray) // at rest clear of the wall at x = -9, ragged edge included
  const p = positionWorld
  const ragged = p.x.add(sin(p.x.mul(5.1).add(sin(p.y.mul(7.3)).mul(1.3))).mul(sin(p.z.mul(6.1).add(p.y.mul(4.7)))).mul(0.4))
  const elsewhere = step(5.5, abs(positionWorld.z)).add(step(15, positionWorld.x)).add(step(positionWorld.x, -9))
  const d = ragged.sub(front).add(elsewhere.mul(u.plan.oneMinus()).mul(100)) as F
  return { solid: d.greaterThan(0), edge: smoothstep(0.35, 0, d).mul(step(0.002, u.xray)).mul(step(u.xray, 0.998)) as F }
}

const bar = (v: F, centre: number, half: number, soft: F) => smoothstep(float(half).add(soft), float(half).sub(soft).max(0), abs(v.sub(centre))) as F

/**
 * The booth's lights as a mirror would show them: follow the reflected ray to the ceiling, or to a side wall, and ask
 * whether a light strip is there. Sharp, moving with the camera and nearly free, where a reflection map would blur.
 */
export function stripLight(P: V3, R: V3, blur: number | F): V3 {
  const c = colors()
  const laneZ = P.z.sub(round(P.z.div(LINE_Z)).mul(LINE_Z)) as F
  const up = smoothstep(0.02, 0.12, R.y) as F
  const t = float(CEILING).sub(P.y).div(max(R.y, 0.02)) as F
  const hx = P.x.add(R.x.mul(t)) as F
  const hz = laneZ.add(R.z.mul(t)) as F
  const soft = t.mul(blur).add(0.015) as F
  const inBooth = smoothstep(-5.4, -4.6, hx).mul(smoothstep(7.4, 6.6, hx)) as F
  const segment = smoothstep(0.5, 0.47, abs(fract(hx.add(5).div(2.4)).sub(0.5))) as F
  const strips = bar(hz, -1.05, 0.11, soft).add(bar(hz, 1.05, 0.11, soft)) as F
  const ceiling = strips.mul(segment).mul(inBooth).mul(up).mul(u.key).mul(3.4) as F
  const sweepD = hx.sub(u.sweep).div(0.32) as F
  const sweep = pow(float(2.718), sweepD.mul(sweepD).negate()).mul(smoothstep(2.4, 2.1, abs(hz))).mul(up).mul(2.2) as F
  const arch = smoothstep(0.17, 0.12, abs(fract(hx.div(1.5)).sub(0.5))).mul(smoothstep(9.4, 9.8, hx)).mul(smoothstep(22.6, 22.2, hx)) as F
  const arches = arch.mul(up).mul(u.tunnel).mul(u.studio.oneMinus()).mul(1.9) as F
  const softbox = smoothstep(1.1, 0.1, abs(hz.sub(0.5))).mul(smoothstep(8, 11, hx)).mul(smoothstep(24, 21, hx)).mul(up).mul(u.studio).mul(3.4) as F

  // side walls: one tall row of coloured light boxes and a low line
  const tw = sign(R.z).mul(HALF_W).sub(laneZ).div(sign(R.z).mul(max(abs(R.z), 0.02))) as F
  const wy = P.y.add(R.y.mul(tw)) as F
  const wx = P.x.add(R.x.mul(tw)) as F
  const wsoft = tw.mul(blur).add(0.02) as F
  const inWall = smoothstep(-5.4, -4.6, wx).mul(smoothstep(7.4, 6.6, wx)) as F
  const boxes = bar(wy, 2.15, 0.34, wsoft).mul(smoothstep(0.46, 0.42, abs(fract(wx.add(5).div(BAY)).sub(0.5)))) as F
  const low = bar(wy, 0.42, 0.035, wsoft) as F
  const wall = boxes.mul(1.15).add(low.mul(1.6)).mul(inWall).mul(u.wall) as F
  const archW = smoothstep(0.17, 0.12, abs(fract(wx.div(1.5)).sub(0.5))).mul(smoothstep(9.4, 9.8, wx)).mul(smoothstep(22.6, 22.2, wx)).mul(u.tunnel).mul(u.studio.oneMinus()).mul(0.8) as F

  // even along the whole car, so it runs over the side as one smooth band instead of patches
  const sideLight = smoothstep(0.9, 0, abs(wy.sub(2.1))).mul(smoothstep(8, 11, P.x)).mul(smoothstep(24, 21, P.x)).mul(u.studio).mul(2.6) as F

  const white = vec3(1, 0.985, 0.97)
  const tint = mix(v3(c.flop), v3(c.glow), step(0.5, fract(floor(wx.add(5).div(BAY)).mul(0.5))))
  const wallColor = mix(vec3(0.95, 0.97, 1), tint, 0.2)
  return white.mul(ceiling.add(sweep).add(arches).add(softbox).add(archW).add(sideLight)).add(wallColor.mul(wall)) as unknown as V3
}

/** Coloured light from the wall behind and the aisle in front, seen only where a surface turns away from the eye. */
export function rimLight(N: V3): V3 {
  const c = colors()
  const from = smoothstep(-0.5, 0.5, N.z) as F
  return mix(v3(c.flop), v3(c.glow), from).mul(fresnel(N, 5)).mul(u.wall).mul(0.5) as unknown as V3
}

/** Light thrown back up by the water under the grating: on whatever faces down or sideways, near the floor. */
export function pitLight(web: DataTexture, N: V3): V3 {
  const c = colors()
  const P = positionWorld
  const laneZ = P.z.sub(round(P.z.div(LINE_Z)).mul(LINE_Z))
  const bay = smoothstep(-5.3, -4.4, P.x).mul(smoothstep(7.3, 6.4, P.x)).mul(smoothstep(4.2, 2.6, abs(laneZ)))
  const low = smoothstep(1.25, 0.1, P.y).mul(smoothstep(0.75, -0.1, N.y))
  const p = mix(vec2(P.x, P.y.add(P.z)), P.xz, step(0.6, abs(N.y)))
  return mix(vec3(1, 0.985, 0.97), v3(c.glow), 0.35).mul(caustics(web, p as never, 0.52)).mul(low).mul(bay).mul(u.key).mul(u.xray.oneMinus()).mul(0.045) as unknown as V3
}

/** One random vector (0..1) per cell of a grid. */
const cellRandom = (cell: V3) => fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))).mul(43758.5453)) as unknown as V3

/** Where the body is flat enough to lay a picture on: its own two axes, and how to turn a tilt in them into a normal. */
function bodyPlane() {
  const n = abs(normalGeometry)
  const flat = n.y.greaterThan(max(n.x, n.z))
  const front = n.z.greaterThan(n.x)
  const p = positionGeometry
  return {
    flat,
    uv: select(flat, p.xz, select(front, p.xy, p.zy)) as unknown as V2,
    tilt: (t: V2) => select(flat, vec3(t.x, 0, t.y), select(front, vec3(t.x, t.y, 0), vec3(0, t.y, t.x))) as unknown as V3,
  }
}

/** A round mark in some cells of a grid: how far this point is from its centre (1 = its rim) and in which direction. */
function marks(uv: V2, cellSize: number, radius: number, share: F, seed: number) {
  const g = uv.div(cellSize)
  const r = cellRandom(vec3(floor(g), seed) as unknown as V3)
  const d = fract(g).sub(r.xy.mul(0.5).add(0.25)).mul(cellSize)
  const size = r.z.mul(0.7).add(0.5).mul(radius)
  const here = step(fract(r.z.mul(17.3)), share).mul(step(0.001, share))
  return { k: length(d).div(size) as F, dir: d.div(max(length(d), 1e-5)) as unknown as V2, here: here as F }
}

/**
 * The car body. Along the line it changes as the real process does: bare metal, grey primer, matt colour coat, wet
 * clearcoat. Each coat arrives as droplets that close to a film where its guns have passed; the clear then flows out
 * and dries on its way to the booth's exit. Metallic flakes and a pearl tone sit in the colour coat, under the clear.
 * The defects (u.peel, crater, dust, run, shade) are shapes in that surface, so they bend the reflections. `only` limits
 * craters and dust to a part of the shape, `size` makes the craters larger.
 */
export function carPaint(web: DataTexture, skin: DataTexture, only: F = float(1) as F, size = 1): MeshPhysicalNodeMaterial {
  const open = vertexColor().r as F // baked shading: dark in the panel gaps and inside the body
  const c = colors()
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide }) // the window frames are single sheets
  const V = cameraPosition.sub(positionWorld).normalize()
  const plane = bodyPlane()
  const s = texture(skin, plane.uv.mul(2.4)) // red, green: the dimples of orange peel; blue: droplets
  const X = positionWorld.x
  const line = X.sub(u.coat) as F // where along the paint line this point is
  const p = positionGeometry

  // ---- coats. The guns move up and down while the body moves past, so the edge of the wet film is slanted.
  const coat = (gun: number) => {
    const cover = smoothstep(-0.3, 0.34, line.sub(gun).sub(p.y.sub(0.6).mul(0.22))) as F
    return smoothstep(s.b, s.b.add(0.22), cover.mul(1.24)) as F
  }
  const primer = coat(-31.2)
  const base = coat(-15.2)
  const clear = coat(GUN_X)
  const since = max(line.sub(GUN_X), 0) as F // metres since the clear went on
  const wet = exp(since.mul(-0.55)) as F

  // ---- the surface: orange peel everywhere it is wanted, and a little on clear that has not flowed out yet
  // one patch of peel and craters on the hood, in the same place on every body (SPOT)
  const patch = smoothstep(0.17, 0.09, length(vec2(p.x.sub(SPOT[0]), p.z.sub(SPOT[1]))).add(s.a.sub(0.5).mul(0.06))).mul(smoothstep(0.6, 0.7, p.y)).mul(u.spot) as F
  const rough = u.peel.add(patch.mul(1.7)).add(exp(since.mul(-1.7)).mul(0.55)).mul(clear) as F
  let tilt = s.rg.sub(0.5).mul(rough).mul(0.17) as unknown as V2
  // just behind the guns the clear is still liquid: slow swells slide down the panel and die away as it sets
  const swell = texture(skin, plane.uv.mul(0.55).add(vec2(sin(u.time.mul(0.21)).mul(0.02), u.time.mul(0.022)))).rg.sub(0.5)
  tilt = tilt.add(swell.mul(exp(since.mul(-0.95))).mul(clear).mul(0.2)) as unknown as V2
  // craters: the clear drew back from a speck of oil, down to the colour, with a raised rim
  const hole = marks(plane.uv, 0.055 * size, 0.0075 * size, max(u.crater.mul(0.22).mul(only), patch.mul(0.75)) as F, 1)
  const inHole = smoothstep(1, 0.72, hole.k).mul(hole.here).mul(clear) as F
  const rim = exp(pow(hole.k.sub(1), 2).mul(-14)).mul(hole.here).mul(clear)
  tilt = tilt.add(hole.dir.mul(rim).mul(sign(hole.k.sub(1.1))).mul(0.5)) as unknown as V2
  // dust: a grain under the clear, which climbs over it
  const grain = marks(plane.uv, 0.05, 0.0032, u.dust.mul(0.3).mul(only) as F, 2)
  tilt = tilt.add(grain.dir.mul(exp(pow(grain.k.sub(0.8), 2).mul(-3))).mul(grain.here).mul(0.55).mul(clear)) as unknown as V2
  const speck = smoothstep(0.75, 0.35, grain.k).mul(grain.here).mul(clear) as F
  // runs: too much clear on a side wall slides down in threads that end in a drop
  const lane = p.x.div(0.085)
  const r = cellRandom(vec3(floor(lane), sign(p.z), 3) as unknown as V3)
  const across = fract(lane).sub(0.5).mul(0.085).add(sin(p.y.mul(23).add(r.x.mul(40))).mul(0.002)) as F
  const end = r.x.mul(0.3).add(0.24) as F
  const width = mix(float(0.004), float(0.0095), smoothstep(0.1, 0, p.y.sub(end))) as F
  const wall = smoothstep(0.45, 0.7, abs(normalGeometry.z)).mul(step(r.y, u.run.mul(0.7))).mul(smoothstep(end.sub(0.012), end.add(0.004), p.y)).mul(smoothstep(end.add(0.34), end.add(0.05), p.y)) as F
  const thread = across.div(width) as F
  const bead = exp(thread.mul(thread).negate()).mul(wall).mul(clear) as F
  tilt = tilt.add(vec2(thread.mul(bead).mul(1.1), 0)) as unknown as V2

  const N = normalWorld.add(plane.tilt(tilt)).normalize() as unknown as V3
  m.normalNode = N.transformDirection(cameraViewMatrix)
  const facing = max(dot(normalWorld, V), 0) as F // the colour follows the panel, only the gloss follows the dimples
  const flop = pow(facing.oneMinus(), 1.35) as F

  // ---- colour: face to flop with the viewing angle, a pearl tone between them
  const shift = smoothstep(0.12, 0.8, flop.add(u.shade.mul(smoothstep(1.18, 1.2, p.x)).mul(0.3))) as F
  const pearl = exp(pow(flop.sub(0.34).div(0.16), 2).negate()) as F
  const pigment = mix(v3(c.face), v3(c.flop), shift).add(v3(c.glow).mul(pearl).mul(0.16)).mul(u.shade.mul(smoothstep(1.18, 1.2, p.x)).mul(0.45).add(1))
  const body = mix(mix(vec3(0.32, 0.33, 0.35), vec3(0.42, 0.42, 0.43), primer), pigment, base).mul(inHole.mul(0.45).oneMinus()).mul(speck.mul(0.8).oneMinus())
  // a red ring for each time the defect was found: fixed in the booth, so the next body slides in under it
  const from = length(vec2(X.sub(2.8 + SPOT[0]), positionWorld.z.sub(SPOT[1]))) as F
  const ring = (n: number) => smoothstep(0.009, 0.006, abs(from.sub(0.2 + n * 0.055))).mul(smoothstep(-0.12, 0, u.found.sub(n))) as F
  const rings = ring(0).add(ring(1)).add(ring(2)).mul(u.spot).mul(step(0.55, normalWorld.y)).mul(step(0.85, p.x)) as F
  m.colorNode = mix(body.mul(open), vec3(0.8, 0.02, 0.015), rings)
  m.metalnessNode = mix(float(0.55).mul(primer.oneMinus()), float(0.55), base)
  // bare and primed metal is uneven; the clearcoat evens it out
  const patchy = s.a.sub(0.5).mul(0.2) as F
  m.roughnessNode = mix(float(0.72).add(patchy), float(0.43), clear)
  m.clearcoatNode = clear.mul(inHole.oneMinus())
  m.clearcoatRoughnessNode = mix(float(0.075), float(0.02), wet).add(rough.mul(0.05))

  // ---- flakes: tiny mirrors, each at its own angle, that flash when one lines up a lamp with the eye. They are never
  // smaller than a pixel: far away, a cell stands for many flakes.
  const w = fwidth(p)
  const px = max(max(w.x, max(w.y, w.z)).mul(0.8), 0.0008) as F
  const flakeCell = pow(float(2), log2(px).ceil()) as F
  const q = cellRandom(floor(p.div(flakeCell)) as unknown as V3).sub(0.5)
  const F = normalWorld.add(q.mul(0.5)).normalize() as unknown as V3
  const lane0 = positionWorld.z.sub(round(positionWorld.z.div(LINE_Z)).mul(LINE_Z))
  const glint = (z: number) => {
    const lamp = vec3(q.y.mul(3), float(CEILING).sub(positionWorld.y), float(z).sub(lane0)).normalize()
    return pow(max(dot(F, lamp.add(V).normalize()), 0), 160)
  }
  const flakes = glint(-1.05).add(glint(1.05)).mul(u.key).mul(base).mul(smoothstep(24, 5, positionWorld.distance(cameraPosition)))
  const flash = mix(v3(c.glow), vec3(1, 1, 1), 0.45).mul(flakes).mul(clear.mul(0.75).add(0.25)).mul(0.3)

  // ---- the neighbour's body is being measured: a line of light, and a fine grid on what it has passed
  const side = X.sub(u.scan) as F
  const mesh = (v: F) => smoothstep(0.0045, 0.002, abs(fract(v.div(0.14)).sub(0.5)).mul(0.14))
  const measured = smoothstep(0.022, 0.006, abs(side)).mul(1.6).add(max(mesh(p.x as F), max(mesh(p.y as F), mesh(p.z as F))).mul(smoothstep(0, -0.05, side)).mul(0.5)).mul(step(positionWorld.z, -5.5)).mul(step(0, X)) as F

  // ---- gloss: the lamps as the clear mirrors them, and wide and tinted as the metallic coat does
  const { solid, edge } = solidMask()
  m.maskNode = solid
  const P = positionWorld as unknown as V3
  const R = reflect(V.negate(), N) as unknown as V3
  const mirror = pow(facing.oneMinus(), 4).mul(0.9).add(0.085) as F
  const gloss = stripLight(P, R, rough.mul(0.028).add(0.016) as F).mul(mirror).mul(0.8).mul(clear).mul(inHole.oneMinus())
  const sheen = stripLight(P, reflect(V.negate(), normalWorld) as unknown as V3, 0.16).mul(body).mul(base).mul(0.3)
  m.emissiveNode = gloss.add(sheen).add(flash).add(rimLight(N).mul(base)).add(pitLight(web, N)).mul(open.mul(open)).mul(rings.oneMinus()).add(vec3(0.55, 0.02, 0.012).mul(rings)).add(vec3(1, 0.985, 0.97).mul(measured)).add(mix(v3(c.agent), v3(c.glow), u.plan).mul(edge).mul(2.6))
  return m
}

/** A theme colour as a live value: when the theme changes, the shaders follow without being built again. */
const live = new WeakMap<Color, V3>()
export function v3(c: Color): V3 {
  if (!live.has(c)) live.set(c, vec3(uniform(c) as unknown as V3))
  return live.get(c)!
}
