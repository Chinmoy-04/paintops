import {
  abs, cameraPosition, cameraViewMatrix, dot, float, floor, fract, max, mix, mx_noise_float, mx_noise_vec3, normalWorld, positionGeometry, positionWorld,
  pow, reflect, round, sign, smoothstep, step, uniform, vec2, vec3, vertexColor,
} from "three/tsl"
import { Color, DoubleSide, MeshPhysicalNodeMaterial, type DataTexture, type Node } from "three/webgpu"
import { tokenColor } from "@/lib/three-colors"
import { caustics, fresnel } from "./surface"

// The shared shader values, and the materials that read them. Colours come from the CSS tokens (index.css), so the
// scene and the interface cannot drift apart.

export type F = Node<"float">
export type V3 = Node<"vec3">

export const u = {
  time: uniform(0),
  key: uniform(1),
  wall: uniform(1),
  sweep: uniform(-20),
  tunnel: uniform(0),
  xray: uniform(0),
  day: uniform(1),
  peel: uniform(0),
  env: uniform(0),
  equip: uniform(0),
  proc: uniform(0),
  hist: uniform(0),
}

export const colors = () => ({
  face: tokenColor("--paint-face"),
  flop: tokenColor("--paint-flop"),
  glow: tokenColor("--paint-glow"),
  agent: tokenColor("--st-run"),
  wait: tokenColor("--st-wait"),
  ok: tokenColor("--st-ok"),
  ground: tokenColor("--background"),
  light: tokenColor("--foreground"),
  day: new Color(0.6, 0.615, 0.625), // the daylit hall, before tone mapping; --day-hall in index.css is its colour on screen
})

export const GUN_X = -0.4 // the clearcoat guns (kin.js, P.side.x)
export const LINE_Z = 9 // metres between paint lines
export const CEILING = 3.45
export const HALF_W = 2.5
export const BAY = 12 / 7 // width of one wall bay (scripts/models/blender/booth.py)

/** 1 where the surface is still solid; the X-ray runs along the booth, with a ragged edge. Other lines stay solid. */
export function solidMask(): { solid: Node<"bool">; edge: F } {
  const front = mix(float(-10), float(15), u.xray) // at rest clear of the wall at x = -9, ragged edge included
  const ragged = positionWorld.x.add(mx_noise_float(positionWorld.mul(3.2)).mul(0.55))
  const elsewhere = step(5.5, abs(positionWorld.z)).add(step(15, positionWorld.x)).add(step(positionWorld.x, -9))
  const d = ragged.sub(front).add(elsewhere.mul(100)) as F
  return { solid: d.greaterThan(0), edge: smoothstep(0.35, 0, d).mul(step(0.002, u.xray)).mul(step(u.xray, 0.998)) as F }
}

const bar = (v: F, centre: number, half: number, soft: F) => smoothstep(float(half).add(soft), float(half).sub(soft).max(0), abs(v.sub(centre))) as F

/**
 * The booth's lights as a mirror would show them: follow the reflected ray to the ceiling, or to a side wall, and ask
 * whether a light strip is there. Sharp, moving with the camera and nearly free, where a reflection map would blur.
 */
export function stripLight(P: V3, R: V3, blur: number): V3 {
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
  const arches = arch.mul(up).mul(u.tunnel).mul(3.2) as F

  // side walls: one tall row of coloured light boxes and a low line
  const tw = sign(R.z).mul(HALF_W).sub(laneZ).div(sign(R.z).mul(max(abs(R.z), 0.02))) as F
  const wy = P.y.add(R.y.mul(tw)) as F
  const wx = P.x.add(R.x.mul(tw)) as F
  const wsoft = tw.mul(blur).add(0.02) as F
  const inWall = smoothstep(-5.4, -4.6, wx).mul(smoothstep(7.4, 6.6, wx)) as F
  const boxes = bar(wy, 2.15, 0.34, wsoft).mul(smoothstep(0.46, 0.42, abs(fract(wx.add(5).div(BAY)).sub(0.5)))) as F
  const low = bar(wy, 0.42, 0.035, wsoft) as F
  const wall = boxes.mul(1.15).add(low.mul(1.6)).mul(inWall).mul(u.wall) as F
  const archW = smoothstep(0.17, 0.12, abs(fract(wx.div(1.5)).sub(0.5))).mul(smoothstep(9.4, 9.8, wx)).mul(smoothstep(22.6, 22.2, wx)).mul(u.tunnel).mul(1.6) as F

  const white = vec3(1, 0.985, 0.97)
  const tint = mix(vec3(c.flop.r, c.flop.g, c.flop.b), vec3(c.glow.r, c.glow.g, c.glow.b), step(0.5, fract(floor(wx.add(5).div(BAY)).mul(0.5))))
  const wallColor = mix(vec3(0.95, 0.97, 1), tint, 0.2)
  return white.mul(ceiling.add(sweep).add(arches).add(archW)).add(wallColor.mul(wall)) as unknown as V3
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

/**
 * The car body. Along the line it changes as the real process does: bare metal, grey primer, matt colour coat, then
 * wet clearcoat once the guns at GUN_X have passed. The colour coat shifts from its face colour to its flop colour
 * with the viewing angle.
 */
export function carPaint(web: DataTexture): MeshPhysicalNodeMaterial {
  const open = vertexColor().r as F // baked shading: dark in the panel gaps and inside the body
  const c = colors()
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide }) // the window frames are single sheets
  const V = cameraPosition.sub(positionWorld).normalize()
  // noise on the body itself, so it travels with the car
  const wave = mx_noise_vec3(positionGeometry.mul(58)).add(mx_noise_vec3(positionGeometry.mul(120)).mul(0.6))
  const N = normalWorld.add(wave.mul(u.peel).mul(0.012)).normalize() as unknown as V3
  m.normalNode = N.transformDirection(cameraViewMatrix)
  const facing = max(dot(N, V), 0) as F
  const flop = pow(float(1).sub(facing), 1.35) as F

  const primer = smoothstep(-31.4, -31, positionWorld.x) as F
  const base = smoothstep(-15.4, -15, positionWorld.x) as F
  const clear = smoothstep(GUN_X - 0.06, GUN_X + 0.02, positionWorld.x) as F

  const flakes = pow(max(mx_noise_float(positionGeometry.mul(420)), 0), 3).mul(clear).mul(0.9) as F
  const coat = mix(vec3(c.face.r, c.face.g, c.face.b), vec3(c.flop.r, c.flop.g, c.flop.b), smoothstep(0.12, 0.8, flop)).mul(flakes.add(1))
  const body = mix(mix(vec3(0.32, 0.33, 0.35), vec3(0.42, 0.42, 0.43), primer), coat, base)
  m.colorNode = body.mul(open)
  m.metalnessNode = mix(float(0.55).mul(float(1).sub(primer)), float(0.5), base)
  // bare and primed metal is uneven; the clearcoat evens it out
  const patchy = mx_noise_float(positionGeometry.mul(vec3(3, 7, 5))).mul(0.12) as F
  m.roughnessNode = mix(float(0.72).add(patchy), float(0.34).add(patchy.mul(0.3)), clear)
  m.clearcoatNode = clear
  m.clearcoatRoughness = 0.05

  const { solid, edge } = solidMask()
  m.maskNode = solid
  const R = reflect(V.negate(), N) as unknown as V3
  const mirror = pow(float(1).sub(facing), 4).mul(0.9).add(0.1) as F
  const wet = stripLight(positionWorld as unknown as V3, R, 0.012).mul(mirror).mul(clear)
  // the metallic coat under the clear also catches the lights, wide and tinted by the paint
  const sheen = stripLight(positionWorld as unknown as V3, R, 0.16).mul(body).mul(base).mul(0.34)
  m.emissiveNode = wet.add(sheen).add(rimLight(N).mul(base)).add(pitLight(web, N)).mul(open.mul(open)).add(vec3(c.agent.r, c.agent.g, c.agent.b).mul(edge).mul(5))
  return m
}

export const v3 = (c: Color) => vec3(c.r, c.g, c.b)
