import {
  abs, cameraPosition, cameraViewMatrix, float, interleavedGradientNoise, max, min, normalWorldGeometry, positionWorld, screenCoordinate, select,
  smoothstep, texture, vec2, vec3, vogelDiskSample,
} from "three/tsl"
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, type DepthTexture } from "three/webgpu"
import { u, type F, type V3 } from "./paint"

// What surfaces are made of: textures of procedural noise, computed once when the world is built. One texture holds a
// normal map (red, green), a roughness map (blue) and a cavity map (alpha), so each surface costs one lookup.

const SIZE = 512

/** Value noise that repeats after `px` by `py` cells, so the texture tiles. */
function tileNoise(px: number, py: number, seed: number) {
  const g = new Float32Array(px * py)
  let s = seed
  for (let i = 0; i < g.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    g[i] = s / 2 ** 32
  }
  return (x: number, y: number) => {
    const fx = x * px
    const fy = y * py
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const a = fx - x0
    const b = fy - y0
    const u = a * a * (3 - 2 * a)
    const v = b * b * (3 - 2 * b)
    const at = (i: number, j: number) => g[(j % py) * px + (i % px)]
    return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v
  }
}

function dataTexture(data: Uint8Array, size: number) {
  const t = new DataTexture(data, size, size, RGBAFormat)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** `grain`: rolled epoxy and painted steel, uneven in all directions. `brushed`: fine streaks along one direction. */
function detailTexture(kind: "grain" | "brushed") {
  const layers = (kind === "grain" ? [[5, 5, 0.42], [13, 13, 0.24], [31, 31, 0.16], [73, 73, 0.1], [151, 151, 0.08]] : [[4, 40, 0.3], [6, 120, 0.4], [10, 256, 0.3]])
    .map(([x, y, k], i) => ({ n: tileNoise(x, y, 77 + i * 91), k }))
  const h = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    let v = 0
    for (const l of layers) v += l.n(x / SIZE, y / SIZE) * l.k
    h[y * SIZE + x] = v
  }
  const rough = tileNoise(9, kind === "grain" ? 9 : 60, 5)
  const data = new Uint8Array(SIZE * SIZE * 4)
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = (y * SIZE + x) * 4
    data[i] = byte(0.5 - (at(x + 1, y) - at(x - 1, y)) * 4)
    data[i + 1] = byte(0.5 - (at(x, y + 1) - at(x, y - 1)) * 4)
    data[i + 2] = byte(rough(x / SIZE, y / SIZE) * 0.6 + at(x, y) * 0.4)
    data[i + 3] = byte((at(x, y) - 0.25) * 2)
  }
  return dataTexture(data, SIZE)
}

/**
 * The skin of wet paint, for 40 cm of body. Red, green: the slopes of orange peel, dimples about 7 mm apart. Blue:
 * droplets, which decide where a coat arrives first. Alpha: slow unevenness.
 */
function skinTexture() {
  const a = tileNoise(58, 58, 11)
  const b = tileNoise(97, 97, 23)
  const fine = tileNoise(230, 230, 37)
  const slow = tileNoise(6, 6, 51)
  const h = (x: number, y: number) => a(x, y) * 0.7 + b(x, y) * 0.3
  const e = 1 / SIZE
  const data = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const [s, t] = [x / SIZE, y / SIZE]
    const slope = (d: number) => Math.max(0, Math.min(255, 127.5 + d * 420))
    data.set([slope(h(s, t) - h((s + e) % 1, t)), slope(h(s, t) - h(s, (t + e) % 1)), (fine(s, t) * 0.65 + b(s, t) * 0.35) * 255, slow(s, t) * 255], (y * SIZE + x) * 4)
  }
  return dataTexture(data, SIZE)
}

/** The bright web that a rippled water surface throws: distance to the nearest of a few points, tiling. */
function causticTexture() {
  const N = 256
  const cells = 6
  let s = 9
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const pts = Array.from({ length: cells * cells }, (_, i) => [((i % cells) + rnd()) / cells, (Math.floor(i / cells) + rnd()) / cells])
  const data = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let d1 = 9
    let d2 = 9
    for (const [px, py] of pts) {
      let dx = Math.abs(px - x / N)
      let dy = Math.abs(py - y / N)
      dx = Math.min(dx, 1 - dx)
      dy = Math.min(dy, 1 - dy)
      const d = Math.hypot(dx, dy) * cells
      if (d < d1) [d1, d2] = [d, d1]
      else if (d < d2) d2 = d
    }
    const web = Math.max(0, 1 - (d2 - d1) * 1.5) ** 2.6
    data.fill(Math.round(web * 255), (y * N + x) * 4, (y * N + x) * 4 + 4)
  }
  return dataTexture(data, N)
}

const MAKE = { grain: () => detailTexture("grain"), brushed: () => detailTexture("brushed"), web: causticTexture, skin: skinTexture }
type Name = keyof typeof MAKE
const made: Partial<Record<Name, DataTexture>> = {}

/** Computes the textures while the models load, one at a time: together they would hold the page for a third of a second. */
export async function makeSurfaces() {
  for (const name of Object.keys(MAKE) as Name[]) {
    made[name] ??= MAKE[name]()
    await new Promise((next) => setTimeout(next))
  }
}
/** A texture of its own for each user, who may dispose of it; the numbers behind it are shared. */
export function surfaceMap(name: Name) {
  const t = (made[name] ??= MAKE[name]()).clone()
  t.needsUpdate = true
  return t
}

/** Two copies of the web drift against each other; light stays where both are bright, so the web seems to swim. */
export function caustics(map: DataTexture, p: ReturnType<typeof vec2>, scale: number): F {
  const t = u.time
  const a = texture(map, p.mul(scale).add(vec2(t.mul(0.031), t.mul(0.021)))).r
  const b = texture(map, p.mul(scale * 0.83).add(vec2(t.mul(-0.026), t.mul(0.034))).add(0.37)).r
  return min(a, b).mul(1.9) as F
}

/** Normal, roughness and cavity of a surface, laid on by world position along the axis it faces (no UVs needed). */
export function detail(map: DataTexture, scale: number, strength: number) {
  const n = normalWorldGeometry
  const a = abs(n)
  const flat = a.y.greaterThan(max(a.x, a.z))
  const front = a.z.greaterThan(a.x)
  const P = positionWorld
  const s = texture(map, select(flat, P.xz, select(front, P.xy, P.zy)).mul(scale))
  const t = s.rg.sub(0.5).mul(2 * strength)
  const tilt = select(flat, vec3(t.x, 0, t.y), select(front, vec3(t.x, t.y, 0), vec3(0, t.y, t.x)))
  const world = n.add(tilt).normalize() as unknown as V3
  return { world, normal: toView(world), rough: s.b as F, cavity: smoothstep(0.1, 0.55, s.a) as F }
}
export const toView = (n: V3) => n.transformDirection(cameraViewMatrix)

/** Light that grazes an edge from behind: strongest where the surface turns away from the eye. */
export function fresnel(N: V3, power: number): F {
  const V = cameraPosition.sub(positionWorld).normalize()
  return float(1).sub(max(N.dot(V), 0)).pow(power) as F
}

/** A wide, even penumbra: 12 comparisons on a disk that turns from pixel to pixel. */
export const softShadow = (radius: number) => ({ depthTexture, shadowCoord, shadow }: { depthTexture: DepthTexture; shadowCoord: V3; shadow: { mapSize: { x: number } } }) => {
  const phi = interleavedGradientNoise(screenCoordinate.xy).mul(6.2832)
  let sum = float(0) as F
  for (let i = 0; i < 12; i++) sum = sum.add(texture(depthTexture, shadowCoord.xy.add(vogelDiskSample(float(i), float(12), phi).mul(radius / shadow.mapSize.x))).compare(shadowCoord.z) as unknown as F) as F
  return sum.div(12)
}
