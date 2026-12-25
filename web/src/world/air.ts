import {
  abs, dot, exp, float, Fn, fract, getViewPosition, hash, instancedBufferAttribute, instanceIndex, interleavedGradientNoise, length, Loop, luminance, max, min, mix, modelWorldMatrix,
  positionWorld, pow, cameraPosition, saturation, screenCoordinate, screenUV, sin, smoothstep, sqrt, step, texture, uniform, vec2, vec3, vec4, uv,
} from "three/tsl"
import { AdditiveBlending, InstancedBufferAttribute, Mesh, Sprite, SpriteNodeMaterial, Vector3, type BufferGeometry, type DataTexture, type Node, type PerspectiveCamera } from "three/webgpu"
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js"
import { P } from "../../sims/booth/kin.js"
import { CEILING, colors, GUN_X, HALF_W, u, v3, type F, type V3 } from "./paint"
import { ROBOT } from "./robot"

// What is in the air of the booth: the paint mist behind the guns, and the lamps' light made visible by it.

const X0 = -5
const X1 = 7

/** The gun's height at a phase of its stroke (kin.js, stroke01, without the eased ends). */
const strokeAt = (phase: F) => abs(fract(phase).mul(2).sub(1)).oneMinus() as F

/**
 * Paint mist. Each puff leaves a gun where the gun was at that moment, crosses to the body, spreads along it and is then
 * carried down to the grating by the booth's air. Its whole path is a function of time, so nothing is simulated.
 */
export function buildMist(count: number) {
  const c = colors()
  const rnd = (k: number) => hash(instanceIndex.add(k * 6007)) as F
  const m = new SpriteNodeMaterial({ transparent: true, depthWrite: false })
  const LIFE = 2.6
  const age = fract(rnd(1).add(u.time.div(LIFE))) as F
  const k = strokeAt(u.phase.sub(age.mul(LIFE).mul(u.rate)) as F)
  const side = step(0.5, rnd(2)).mul(2).sub(1) as F
  const cross = smoothstep(0, 0.09, age) as F // the flight from the gun to the panel
  const spread = sqrt(max(age.sub(0.05), 0)) as F
  const sink = pow(max(age.sub(0.06), 0), 1.35).mul(1.9) as F
  const y0 = k.mul(P.side.stroke).add(P.side.lo) as F
  const y = y0.add(rnd(3).sub(0.5).mul(spread).mul(0.75)).sub(sink) as F
  m.positionNode = vec3(
    float(GUN_X).add(rnd(4).sub(0.5).mul(cross.mul(0.16).add(spread.mul(1.15)))).add(sin(u.time.mul(0.9).add(rnd(5).mul(40))).mul(spread).mul(0.08)),
    max(y, 0.04),
    side.mul(mix(float(ROBOT.tipZ), float(1.0), cross).add(spread.mul(rnd(6)).mul(0.42))),
  )
  m.scaleNode = cross.mul(0.05).add(spread.mul(0.42)).add(0.03).mul(rnd(7).mul(0.7).add(0.65)) as unknown as Node<"vec2">
  const soft = smoothstep(0.5, 0, length(uv().sub(0.5))) as F
  m.colorNode = mix(mix(v3(c.face), v3(c.glow), rnd(8)), vec3(0.95, 0.96, 0.97), smoothstep(0, 0.4, age).mul(0.55).add(0.3)).mul(mix(float(0.35), float(1.05), u.day))
  m.opacityNode = pow(soft, 1.6).mul(smoothstep(0, 0.03, age)).mul(pow(age.oneMinus(), 1.5)).mul(mix(float(0.34), float(0.13), cross)).mul(u.spray).mul(smoothstep(0.6, 2, positionWorld.distance(cameraPosition)))
  const o = new Sprite(m)
  o.count = count
  o.frustumCulled = false
  return { object: o, dispose: () => m.dispose() }
}

/**
 * The X-ray's points: a few thousand places on a surface. They burst off it where the X-ray's edge passes, settle back
 * as fine dust on the lines, and leave the same way when the surface turns solid again. u.xray alone drives them.
 */
export function pointCloud() {
  const c = colors()
  const m = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending })
  const make = (g: BufferGeometry, count: number) => {
    const mesh = new Mesh(g)
    let seed = 7
    const sampler = new MeshSurfaceSampler(mesh)
    // seeded, so the points are the same on every visit (the method is missing from the types)
    ;(sampler as unknown as { randomFunction: () => number }).randomFunction = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    sampler.build()
    const at = new Float32Array(count * 3)
    const out = new Float32Array(count * 3)
    const p = new Vector3()
    const n = new Vector3()
    for (let i = 0; i < count; i++) {
      sampler.sample(p, n)
      p.toArray(at, i * 3)
      n.toArray(out, i * 3)
    }
    const a = instancedBufferAttribute(new InstancedBufferAttribute(at, 3)) as unknown as V3
    const o = instancedBufferAttribute(new InstancedBufferAttribute(out, 3)) as unknown as V3
    const own = m.clone() as SpriteNodeMaterial
    const r = hash(instanceIndex.add(311)) as F
    const past = mix(float(-9.4), float(15), u.xray).sub(modelWorldMatrix.mul(vec4(a, 1)).x) as F // metres behind the edge
    const burst = exp(abs(past).mul(-1.5)).mul(r.mul(0.8).add(0.2)) as F
    own.positionNode = a.add(o.mul(burst).mul(0.5)).add(vec3(0, burst.mul(r).mul(0.5), 0))
    own.scaleNode = burst.mul(0.022).add(0.013).mul(smoothstep(-0.7, 0, past)) as unknown as Node<"vec2">
    own.colorNode = mix(v3(c.agent), vec3(1, 1, 1), burst.mul(0.5))
    const twinkle = sin(u.time.mul(r.mul(2).add(0.6)).add(r.mul(90))).mul(0.3).add(0.7)
    own.opacityNode = smoothstep(0.5, 0.2, length(uv().sub(0.5))).mul(burst.mul(1.3).add(0.6)).mul(twinkle).mul(smoothstep(0, 0.04, u.xray)).mul(u.plan.oneMinus())
    const s = new Sprite(own)
    s.count = count
    s.frustumCulled = false
    return { object: s, dispose: () => own.dispose() }
  }
  return make
}

/**
 * Light in the booth's air, over the finished picture: walks along each line of sight as far as the nearest surface
 * and adds up the light of the two lamp rows (widening curtains, as filtered air shows them) and of the mist.
 */
export function boothAir(image: Node<"vec4">, depth: Node<"float">, camera: PerspectiveCamera, haze: DataTexture, steps: number): Node<"vec4"> {
  const c = colors()
  const toView = uniform(camera.projectionMatrixInverse)
  const toWorld = uniform(camera.matrixWorld)
  return Fn(() => {
    const view = getViewPosition(screenUV, depth, toView)
    const end = toWorld.mul(vec4(view, 1)).xyz as unknown as V3
    const eye = toWorld.mul(vec4(0, 0, 0, 1)).xyz as unknown as V3
    const ray = end.sub(eye) as unknown as V3
    const far = length(ray) as F
    const dir = ray.div(far) as unknown as V3
    // the part of the line of sight inside the booth
    const safe = dir.add(vec3(1e-5)) as unknown as V3
    const a = vec3(X0, 0, -HALF_W).sub(eye).div(safe)
    const b = vec3(X1, CEILING, HALF_W).sub(eye).div(safe)
    const lo = min(a, b)
    const hi = max(a, b)
    const t0 = min(max(max(lo.x, lo.y), max(lo.z, 0)), far) as F // a ray that misses the booth must not run to infinity
    const t1 = min(min(hi.x, hi.y), min(hi.z, far)) as F
    const span = max(t1.sub(t0), 0) as F
    const stride = span.div(steps) as F
    const lamp = float(0).toVar()
    const cloud = float(0).toVar()
    const jitter = interleavedGradientNoise(screenCoordinate.xy)
    const gunY = u.stroke.mul(P.side.stroke).add(P.side.lo) as F
    Loop(steps, ({ i }) => {
      const p = eye.add(dir.mul(t0.add(stride.mul(float(i).add(jitter))))).toVar() as unknown as V3
      const drop = max(float(CEILING).sub(p.y), 0) as F
      const w = drop.mul(0.13).add(0.13) as F
      const off = min(abs(p.z.sub(1.05)), abs(p.z.add(1.05))).div(w) as F
      const gap = smoothstep(0.5, 0.4, abs(fract(p.x.add(5).div(2.4)).sub(0.5))).mul(0.75).add(0.25)
      const drift = texture(haze, vec2(p.x.mul(0.21).add(p.z.mul(0.13)), p.y.mul(0.09).add(u.time.mul(0.02)))).a
      lamp.addAssign(exp(off.mul(off).negate()).mul(gap).div(w).mul(drift.mul(1.5).add(0.1)).mul(exp(drop.mul(-0.35))))
      // the cloud hangs below the guns and leans the way the line moves
      const g = vec3(p.x.sub(GUN_X + 0.1).mul(1.15), max(p.y.sub(gunY), 0).mul(2.6).add(max(gunY.sub(p.y), 0).mul(0.75)), abs(p.z).sub(1.12).mul(2.4))
      cloud.addAssign(exp(dot(g, g).mul(-2.2)).mul(drift.mul(1.3).add(0.2)))
    })
    const shaft = lamp.mul(stride).mul(u.key).mul(u.shafts).mul(0.03)
    const fog = cloud.mul(stride).mul(u.spray).mul(0.55)
    const veil = exp(fog.negate()).oneMinus() as F
    const mist = mix(v3(c.glow), vec3(1, 1, 1), 0.72).mul(mix(float(0.35), float(0.95), u.day))
    return vec4(mix(image.rgb, mist, veil.mul(0.75)).add(vec3(1, 0.975, 0.94).mul(shaft)), image.a)
  })() as unknown as Node<"vec4">
}

/** Colour grading, on the linear picture before tone mapping: deeper darks, livelier paint, cool shadows, warm light. */
export function grade(image: Node<"vec4">, amount = 1): Node<"vec4"> {
  const l = luminance(image.rgb) as F
  const mid = 0.42
  const contrast = image.rgb.max(0).div(mid).pow(vec3(1 + 0.2 * amount)).mul(mid)
  const toned = contrast.mul(mix(vec3(0.95, 1.0, 1.06), vec3(1.02, 1.0, 0.975), smoothstep(0.05, 0.9, l)))
  // whites stay as they are: the hall's light must match the page around it
  return vec4(mix(saturation(toned as unknown as V3, 1 + 0.16 * amount), image.rgb, smoothstep(0.5, 0.66, l)), image.a) as unknown as Node<"vec4">
}
