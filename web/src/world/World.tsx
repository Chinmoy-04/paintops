import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { abs, densityFogFactor, fog, luminance, max, mix, pass, positionWorld, screenSize, smoothstep, step, vec2, vec3, vec4 } from "three/tsl"
import { ACESFilmicToneMapping, AmbientLight, BackSide, BoxGeometry, Color, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, PMREMGenerator, RenderPipeline, Scene, WebGPURenderer, Vector3, type Node } from "three/webgpu"
import { bloom } from "three/addons/tsl/display/BloomNode.js"
import { depthAwareBlur } from "three/addons/tsl/display/depthAwareBlur.js"
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js"
import { ao } from "three/addons/tsl/display/GTAONode.js"
import { currentLook, onLook } from "@/lib/look"
import { boothAir, grade } from "./air"
import { buildWorld, loadModels, type Models, type Reflection } from "./build"
import { covered, report } from "./loading"
import { colors, u, v3 } from "./paint"
import { boothPlace, closeUp, damp, flightState, flown, LAST, storyState, SWAP, type State } from "./stations"
import { endFlight, goalState, onWorld, setDay, world } from "./store"
import { BRISK, CALM, governor, lowerQuality, pacer, SETTINGS, type Quality, type Tier } from "./tier"

type DrawTier = Exclude<Tier, "still">

/** Frame statistics for the checks in docs/UI_PROGRESS.md: read `window.__world` in the console. */
declare global {
  interface Window {
    __world?: { tier: string; backend: string; ms: number; calls: number; triangles: number; frames: number; geometries: number; textures: number; moving: boolean }
  }
}

const tag = new Vector3()
/** What the page on screen adds to the picture (build.ts, Extra). */
const extra = (fly?: Flight | null) => ({ signs: world.signs, pulses: world.pulses, trail: world.trail, flying: Boolean(fly), air: fly?.swapped && (fly.x || fly.z) ? Math.min(1, fly.since / 0.8) : 1, close: (fly ? fly.swapped : world.view.kind === "place" && world.view.place === "booth") ? world.close : null })
/** On the way into a booth: where the camera came from, in the axes of that booth, and whether the detailed booth stands there yet. */
type Flight = { id: string; from: State; x: number; z: number; t: number; swapped: boolean; since: number }
const FLIGHT = 2.4 // seconds
/** So long after the last scroll, key or pointer movement the scene goes over to its calm pace. */
const REST = 1500 // milliseconds
/** How long the page transition needs until it covers the screen (`paint-pass` in index.css): the camera changes booths behind it. */
const COVERED_AFTER = 0.4

/** Lays each booth's button over that booth in the picture: as large as the booth looks from here. */
function placeBooths(camera: PerspectiveCamera, width: number, height: number) {
  for (const el of world.booths) {
    const b = boothPlace(el.dataset.booth!)
    if (!b) continue
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const dx of [-5, 5]) for (const y of [0.4, 3]) for (const dz of [-1.8, 1.8]) {
      tag.set(b.x + dx, y, b.z + dz).project(camera)
      x0 = Math.min(x0, ((tag.x + 1) / 2) * width)
      x1 = Math.max(x1, ((tag.x + 1) / 2) * width)
      y0 = Math.min(y0, ((1 - tag.y) / 2) * height)
      y1 = Math.max(y1, ((1 - tag.y) / 2) * height)
    }
    el.style.transform = `translate3d(${x0.toFixed(1)}px, ${y0.toFixed(1)}px, 0)`
    el.style.width = `${(x1 - x0).toFixed(1)}px`
    el.style.height = `${(y1 - y0).toFixed(1)}px`
    // the beam over the booth's exit: the control room hangs the name there, clear of what happens inside
    tag.set(b.x + 6, 2.9, b.z).project(camera)
    el.style.setProperty("--door-x", `${(((tag.x + 1) / 2) * width - x0).toFixed(1)}px`)
    el.style.setProperty("--door-y", `${(((1 - tag.y) / 2) * height - y0).toFixed(1)}px`)
  }
}
/**
 * Lays the page's own bars and words over the results. The picture is drawn below the screen's resolution, with focus and
 * glow on top, which is right for a scene and too soft for small text.
 */
function placeChart(el: HTMLElement, chart: ReturnType<typeof buildWorld>["chart"], camera: PerspectiveCamera, width: number, height: number) {
  el.style.opacity = chart.shown().toFixed(3)
  el.style.visibility = chart.shown() > 0.01 ? "visible" : "hidden"
  if (chart.shown() <= 0.01) return
  const onScreen = (v: Vector3) => {
    v.project(camera)
    return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height] as const
  }
  const top = onScreen(chart.label(0, tag))[1]
  el.style.setProperty("--m", `${((onScreen(chart.label(3, tag))[1] - top) / (3 * 0.72)).toFixed(1)}px`) // a metre there, in pixels
  el.querySelectorAll("path").forEach((path, bar) => path.setAttribute("d", `M${[0, 1, 2, 3].map((i) => onScreen(chart.corner(bar, i, tag)).map((n) => n.toFixed(2)).join()).join("L")}Z`))
  el.querySelectorAll<HTMLElement>("[data-row], [data-bar]").forEach((word) => {
    const { row, bar } = word.dataset
    const [x, y] = onScreen(row ? chart.label(+row, tag) : chart.value(+bar!, tag))
    word.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translateY(-50%)`
  })
}
/** `?plan` keeps the drawing, for its still (scripts/stills.mjs). */
const HOLD_PLAN = new URLSearchParams(window.location.search).has("plan")
const setUps = new WeakMap<WebGPURenderer, Promise<unknown>>()

/**
 * Prepares the shaders and reports how far that is. The pass itself has no way to say so, but the renderer behind it has. The
 * floor's reflection goes first: the scene would otherwise prepare it in one go, and the page would stop for that long.
 */
async function heard(gl: WebGPURenderer, reflection: Reflection | null, prepare: () => Promise<void>) {
  const compile = gl.compileAsync as (...a: unknown[]) => Promise<void>
  const part = (from: number, to: number) => (e: ProgressEvent) => report("light", from + ((to - from) * e.loaded) / e.total)
  gl.compileAsync = (async (scene: Scene, camera: PerspectiveCamera) => {
    if (reflection) {
      const [target, mrt] = [gl.getRenderTarget(), gl.getMRT()]
      const mirrored = reflection.node.getVirtualCamera(camera)
      reflection.floor.visible = false // as when it is drawn: the floor is not in its own reflection
      gl.setRenderTarget(reflection.node.getRenderTarget(mirrored))
      gl.setMRT(null)
      try {
        await compile.call(gl, scene, mirrored, null, part(0, 0.65))
      } finally {
        reflection.floor.visible = true
        gl.setRenderTarget(target)
        gl.setMRT(mrt)
      }
    }
    await compile.call(gl, scene, camera, null, part(reflection ? 0.65 : 0, 1))
  }) as typeof gl.compileAsync
  try {
    await prepare()
  } finally {
    gl.compileAsync = compile as typeof gl.compileAsync
  }
}

/**
 * Draws once for the shaders only: they are built in the background, and what they belong to is left out of the picture. Built on
 * demand instead, they stop the whole browser, the loading screen included. `compileAsync` does this for the scene itself, but
 * not for what is drawn along with it: the floor's reflection, the shadows, the effects, the light-box room.
 */
async function rehearse(gl: WebGPURenderer, draw: () => unknown) {
  type Pipelines = { getForRender(o: unknown, promises: Promise<unknown>[]): unknown; updateForRender?: (o: unknown) => void }
  const pipelines = (gl as unknown as { _pipelines: Pipelines })._pipelines
  const waiting: Promise<unknown>[] = []
  pipelines.updateForRender = (o) => void pipelines.getForRender(o, waiting)
  try {
    await draw()
  } finally {
    delete pipelines.updateForRender // the class's own again
  }
  await Promise.all(waiting)
}

/** The one persistent canvas. It draws while Home is open or something moves, and rests otherwise. */
export default function World({ tier: first, onReady, onFail }: { tier: DrawTier; onReady: () => void; onFail: () => void }) {
  const [{ tier, scale }, setQuality] = useState<Quality>({ tier: first, scale: 1 })
  const [models, setModels] = useState<Models | null>(null)
  // the models stay when a slow device drops a tier: loading others would cost more than it saves
  useEffect(() => {
    let alive = true
    loadModels(first, (share) => report("fetch", share)).then((m) => {
      report("build", 0)
      if (alive) setModels(m)
    }, onFail)
    return () => {
      alive = false
    }
  }, [first, onFail])
  const set = SETTINGS[tier]
  if (!models) return null
  return (
    <Canvas
      frameloop="demand"
      shadows="percentage"
      dpr={Math.min(Math.max(1, window.devicePixelRatio), set.dpr) * scale}
      camera={{ fov: 30, near: 0.1, far: 160 }}
      style={{ pointerEvents: "none" }}
      gl={async (props) => {
        const renderer = new WebGPURenderer({ canvas: props.canvas as HTMLCanvasElement, antialias: true, powerPreference: "high-performance" })
        await renderer.init()
        renderer.toneMapping = ACESFilmicToneMapping
        renderer.toneMappingExposure = 1.25
        return renderer
      }}
      aria-hidden
    >
      <Plant key={tier} tier={tier} first={first} models={models} onReady={onReady} onSlow={() => setQuality((q) => lowerQuality(q) ?? q)} />
    </Canvas>
  )
}

function Plant({ tier, first, models, onReady, onSlow }: { tier: DrawTier; first: DrawTier; models: Models; onReady: () => void; onSlow: () => void }) {
  const gl = useThree((s) => s.gl) as unknown as WebGPURenderer
  const scene = useThree((s) => s.scene) as unknown as Scene
  const camera = useThree((s) => s.camera) as unknown as PerspectiveCamera
  const size = useThree((s) => s.size)
  const get = useThree((s) => s.get)
  const advance = useThree((s) => s.advance)
  const set = SETTINGS[tier]

  // Every picture is asked for here, not from Fiber's own loop, which draws as often as the screen refreshes.
  const pace = useRef({ due: pacer(), gap: BRISK, asked: 0, input: 0 })
  const invalidate = useCallback((gap = BRISK) => {
    const clock = pace.current
    clock.gap = gap
    if (clock.asked) return
    const tick = (now: number) => {
      const draw = clock.due(now, clock.gap)
      clock.asked = draw ? 0 : requestAnimationFrame(tick)
      if (draw) advance(now)
    }
    clock.asked = requestAnimationFrame(tick)
  }, [advance])
  useEffect(() => {
    const clock = pace.current
    return () => {
      cancelAnimationFrame(clock.asked)
      clock.asked = 0
    }
  }, [])

  const plant = useMemo(() => buildWorld(models, set), [models, set])
  const pipeline = useMemo(() => {
    const p = new RenderPipeline(gl)
    const scenePass = pass(scene, camera)
    const color = scenePass.getTextureNode("output")
    let image: Node<"vec4"> = color
    if (set.ao) {
      // ambient occlusion from the depth buffer: dark where surfaces meet. Lamps and highlights are light, not surface.
      const depth = scenePass.getTextureNode("depth")
      const gtao = ao(depth, null as unknown as Node, camera) // no normals given: it rebuilds them from the depth
      gtao.resolutionScale = 0.5
      gtao.radius.value = 0.22 // contact only: the models carry their own baked shading
      gtao.scale.value = 0.9
      gtao.samples.value = 16
      const texel = screenSize.reciprocal().mul(2)
      const smooth = (x: number, y: number) => depthAwareBlur(gtao.getTextureNode(), depth, texel.mul(vec2(x, y)), camera, 2, 0.4)
      const open = smooth(1.5, 0).add(smooth(0, 1.5), smooth(1.2, 1.2), smooth(1.2, -1.2)).mul(0.25)
      image = vec4(color.rgb.mul(mix(open, 1, smoothstep(0.3, 1, luminance(color.rgb)))), color.a)
    }
    if (set.shafts) image = boothAir(image, scenePass.getTextureNode("depth") as unknown as Node<"float">, camera, plant.haze, set.shafts)
    if (set.focus) image = dof(image, scenePass.getViewZNode(), u.sharpAt, u.sharpRange, u.blur) as unknown as Node<"vec4">
    if (set.bloom) image = image.add(bloom(color, 0.26, 0.6, 1)) as unknown as Node<"vec4">
    p.outputNode = grade(image)
    return { render: () => p.render(), prepare: () => rehearse(gl, () => heard(gl, plant.reflection, () => scenePass.compileAsync(gl))), dispose: () => p.dispose() }
  }, [gl, scene, camera, set, plant])

  // Setting up takes a moment and must not overlap with another set-up on the same renderer (a tier change while the
  // shaders compile, React's double mount in development), so they wait for each other.
  useEffect(() => {
    let alive = true
    let clear: (() => void) | null = null
    const setUp = async () => {
      if (!alive) return
      world.live = true
      const scene = get().scene as unknown as Scene
      const c = colors()
      hall.current = c
      scene.background = new Color().copy(c.ground)
      // Haze, thicker with distance. It also hides the other lines and booths until the story needs them (u.veil), so nothing
      // is switched on or off in sight. The floor stays, and only fades far behind.
      const { y } = positionWorld
      const x = positionWorld.x.sub(u.focus.x)
      const z = positionWorld.z.sub(u.focus.y)
      // (the booths further up the middle line are not drawn in thick haze, when chapter 7 lifts the bodies to their height)
      // on a flight into a booth its whole line goes too, but for the cars: the booth before it, the one after it and their gratings
      const ahead = smoothstep(8.2, 9.4, x).mul(max(smoothstep(1.2, 1.3, abs(z)), smoothstep(2, 2.2, y))).mul(u.focus.z)
      const elsewhere = max(smoothstep(4.8, 6.2, abs(z)), smoothstep(-8.9, -9.4, x.sub(u.focus.z.mul(2.2))).mul(max(smoothstep(1.2, 1.3, abs(z)), smoothstep(2, 2.2, y))).mul(step(u.veil, 0.9).max(u.focus.z)), ahead).mul(smoothstep(0.01, 0.05, y.add(u.focus.z.mul(0.01)))).max(smoothstep(-6, -17, z))
      const lineEnd = smoothstep(19.5, 23, positionWorld.x).mul(u.open).mul(step(0.01, y)) // from above, the cars drive off into the haze
      ;(scene as Scene & { fogNode: unknown }).fogNode = fog(u.fogColor, max(densityFogFactor(u.fog), elsewhere.mul(u.veil), lineEnd))
      scene.add(plant.root)
      // a small light-box room, blurred: soft tinted reflections for metal and paint
      const room = new Scene()
      room.add(new AmbientLight("#fff", 1))
      const lamp = (color: Node<"vec3">, k: number, s: [number, number, number], p: [number, number, number]) => {
        const m = new MeshBasicNodeMaterial()
        m.colorNode = color.mul(k)
        const b = new Mesh(new BoxGeometry(...s), m)
        b.position.set(...p)
        room.add(b)
      }
      const shell = new MeshBasicNodeMaterial({ side: BackSide })
      shell.colorNode = v3(c.ground).mul(1.6).add(0.1)
      room.add(new Mesh(new BoxGeometry(24, 8, 12), shell))
      lamp(vec3(1, 0.98, 0.96), 7, [14, 0.1, 0.5], [0, 3.6, 1.4])
      lamp(vec3(1, 0.98, 0.96), 7, [14, 0.1, 0.5], [0, 3.6, -1.4])
      lamp(mix(vec3(1, 1, 1), v3(c.face), 0.35), 2.2, [6, 1.2, 0.1], [-4, 1, -5.5])
      lamp(mix(vec3(1, 1, 1), v3(c.glow), 0.35), 2.2, [6, 1.2, 0.1], [4, 1, 5.5])
      const pmrem = new PMREMGenerator(gl)
      let env!: ReturnType<typeof pmrem.fromScene>
      await rehearse(gl, () => (env = pmrem.fromScene(room, 0.03)))
      pmrem.fromScene(room, 0.03, 0.1, 100, { renderTarget: env })
      scene.environment = env.texture
      scene.environmentIntensity = 0.5
      if (plant.look !== currentLook()) plant.retint() // the theme changed while the plant was being built
      const offLook = onLook(() => {
        plant.retint()
        pmrem.fromScene(room, 0.03, 0.1, 100, { renderTarget: env })
        invalidate()
      })
      // Compile the shaders behind the still, a few at a time, with everything in view; otherwise the page would freeze for
      // seconds, and again each time a new part of the plant comes into view.
      plant.pose(goalState(), 0, 0, null, world.narrow, extra())
      const undo = plant.showAll()
      clear = () => {
        offLook()
        room.traverse((o) => {
          if (o instanceof Mesh) {
            o.geometry.dispose()
            ;(o.material as MeshBasicNodeMaterial).dispose()
          }
        })
        scene.remove(plant.root)
        scene.environment = null
        env.dispose()
        pmrem.dispose()
        plant.dispose()
        pipeline.dispose()
      }
      report("build", 1)
      try {
        await pipeline.prepare()
        await rehearse(gl, pipeline.render)
        await rehearse(gl, pipeline.render) // some effects only start once the first ones have drawn
      } finally {
        undo()
      }
      if (!alive) return
      compiled.current = true
      invalidate()
    }
    const wait = (job: () => unknown) => void setUps.set(gl, (setUps.get(gl) ?? Promise.resolve()).then(job).catch((e) => console.error(e)) as Promise<unknown>)
    wait(setUp)
    return () => {
      alive = false
      world.live = false
      wait(() => clear?.())
    }
  }, [plant, pipeline, get, gl, invalidate])

  // Draw when a page changes the view, the pointer moves or the window is shown again.
  useEffect(() => {
    const wake = () => {
      pace.current.input = performance.now()
      if (document.visibilityState === "visible") invalidate()
    }
    const off = onWorld(wake) // scrolling and the pointer arrive here too
    const inputs = ["pointerdown", "keydown", "wheel"] as const
    for (const name of inputs) window.addEventListener(name, wake, { passive: true })
    document.addEventListener("visibilitychange", wake)
    wake()
    return () => {
      off()
      for (const name of inputs) window.removeEventListener(name, wake)
      document.removeEventListener("visibilitychange", wake)
    }
  }, [invalidate, size])

  const compiled = useRef(false)
  const hall = useRef<ReturnType<typeof colors> | null>(null)
  const cur = useRef<State | null>(null)
  const look = useRef({ x: 0, y: 0, sweep: -20, time: 0, frames: 0, last: 0, plan: 0, at: -1, ease: 0, dived: false, covered: 0, gap: 0, fly: null as Flight | null })
  const gov = useMemo(() => governor(), [])

  useFrame((frame, rawDt) => {
    if (!compiled.current) return
    const camera = frame.camera as unknown as PerspectiveCamera
    const dt = Math.min(rawDt, 1 / 20)
    const l = look.current
    // In the story the camera glides along its own path: what lags behind the scroll is above all the place in the story, or a
    // quick scroll would take the camera straight through the walls. After a jump of more than a chapter, or on the way from
    // another page, it goes there directly and gently (`ease` runs from 1 to 0).
    const aim = world.view.kind === "story" ? world.view.progress : -1
    if (aim < 0 || Math.abs(aim - l.at) > 1) {
      l.at = aim
      l.ease = 1
    }
    l.ease *= Math.exp(-1.6 * dt)
    l.at = Math.abs(aim - l.at) < 1e-4 ? aim : l.at + (aim - l.at) * (1 - Math.exp(-9 * dt))
    // over the plant the camera leans toward the chosen booth, and then flies into it (`goalState` knows)
    const chosen = world.dive || (world.highlight && aim >= LAST - 0.02 && l.at > LAST - 0.02)
    if (chosen) l.ease = 1
    let goal = aim < 0 || chosen ? goalState() : storyState(l.at, world.narrow)
    // Every booth is the same model, and only this one is drawn in full. Behind the page transition the camera moves over to it.
    if (world.dive) l.dived = true
    else if (l.dived) {
      if (aim >= 0) l.dived = false
      else if (l.covered < COVERED_AFTER && cur.current) {
        l.covered += dt
        goal = { ...cur.current }
      } else {
        l.dived = false
        l.covered = 0
        cur.current = { ...goal, px: goal.px + 3.5, py: goal.py + 2.6, pz: goal.pz + 2.2 }
      }
    }
    // first frame: start where the page already is, not at the top of the story
    if (!cur.current) {
      cur.current = { ...goal }
      l.plan = tier === first && world.view.kind === "story" && world.view.progress < 0.3 ? 1 : 0
    }
    const story = world.view.kind === "story"
    // into a booth of the control room: one move by the clock, so that it starts and ends gently
    if (world.fly !== (l.fly?.id ?? null)) {
      const b = world.fly && boothPlace(world.fly)
      const c = cur.current
      l.fly = b ? { id: world.fly!, x: b.x - 1, z: b.z, t: 0, swapped: false, since: 0, from: { ...c, px: c.px - b.x + 1, tx: c.tx - b.x + 1, pz: c.pz - b.z, tz: c.tz - b.z } } : null
    }
    const f = l.fly
    if (f) {
      f.t = Math.min(1, f.t + dt / FLIGHT)
      const at = flightState(f.from, closeUp(world.close.view, world.close.turn, world.narrow), f.t)
      if (!f.swapped && flown(f.t) >= SWAP) {
        f.swapped = true
        plant.swap(f.id)
      }
      if (f.swapped) f.since += dt
      const [x, z] = f.swapped ? [0, 0] : [f.x, f.z]
      cur.current = goal = { ...at, px: at.px + x, tx: at.tx + x, pz: at.pz + z, tz: at.tz + z }
      if (f.t > 0.8) delete document.documentElement.dataset.flight
      if (f.t === 1) endFlight()
    }
    ;(u.focus.value as Vector3).set(f && !f.swapped ? f.x : 0, f && !f.swapped ? f.z : 0, f ? 1 : 0)
    const moving = f !== null || damp(cur.current, goal, world.dive ? 2.4 : chosen ? 3 : story ? 15 - 11 * l.ease : 3.4, dt) || l.at !== aim || l.dived
    const s = cur.current
    l.time += dt
    l.x += (world.pointer.x - l.x) * (1 - Math.exp(-3 * dt))
    l.y += (world.pointer.y - l.y) * (1 - Math.exp(-3 * dt))
    // the light sweep follows the pointer along the booth; without a pointer it drifts by itself
    const wander = Math.sin(l.time * 0.35) * 3.4
    l.sweep += (1 + l.x * 5 + wander * (Math.abs(l.x) < 0.02 ? 1 : 0.25) - l.sweep) * (1 - Math.exp(-2.2 * dt))
    u.sweep.value = l.sweep

    // the opening starts as a drawing of the booth, as the picture shown while it loads, and is then built from it
    if (l.plan > 0 && !HOLD_PLAN && l.frames > 8 && !covered()) l.plan = world.view.kind !== "story" || world.view.progress > 0.5 ? 0 : Math.max(0, l.plan - dt / 2.4)
    u.plan.value = l.plan > 0 ? 1 : 0
    plant.pose(l.plan > 0 ? { ...s, xray: l.plan * l.plan * (3 - 2 * l.plan) } : s, dt, l.time, !f && (!story || l.at > LAST - 0.1) ? world.highlight : null, world.narrow, extra(f))
    // daylight: the far end of the hall melts into its own light, so there is no horizon and no edge behind the text
    const c = hall.current!
    const hallScene = frame.scene as unknown as Scene
    const background = hallScene.background as Color
    background.lerpColors(c.ground, c.day, s.day)
    ;(u.fogColor.value as Color).copy(background)
    // thinner for the wide views, so their subject stays crisp
    const far = Math.hypot(s.px - s.tx, s.py - s.ty, s.pz - s.tz)
    u.fog.value = 0.012 + (Math.min(0.022, 0.14 / far) - 0.012) * s.day
    hallScene.environmentIntensity = 0.5 + 0.35 * s.day
    if (story) setDay(s.day)
    camera.position.set(s.px + l.x * 0.22, s.py + l.y * 0.1, s.pz)
    camera.lookAt(s.tx + l.x * 0.05, s.ty, s.tz)
    // a squarer window sees as much from side to side as a wide one, so no subject is cut off
    const aspect = size.width / size.height
    const widen = world.narrow ? 1 : Math.max(1, 1.55 / aspect)
    camera.fov = (Math.atan(Math.tan((s.fov * Math.PI) / 360) * widen) * 360) / Math.PI
    camera.updateMatrixWorld()
    camera.setViewOffset(size.width, size.height, -s.sx * size.width, -s.sy * size.height, size.width, size.height)
    camera.updateProjectionMatrix()
    if (world.view.kind === "story" && world.tags.length) {
      world.tags.forEach((el, i) => {
        const on = el.dataset.on !== undefined
        if (!on) return
        plant.tagAt(i, tag).project(camera)
        el.style.transform = `translate3d(${Math.min(((tag.x + 1) / 2) * size.width, size.width - 210).toFixed(1)}px, ${(((1 - tag.y) / 2) * size.height).toFixed(1)}px, 0)`
      })
    }
    world.over?.(camera, size.width, size.height)
    if (world.chart) placeChart(world.chart, plant.chart, camera, size.width, size.height)
    if (world.booths.length) {
      const control = world.view.kind === "place" && world.view.place === "control"
      const show = (control ? s.signs > 0.9 : story && l.at > LAST - 0.05 && s.plant > 0.9) && !world.dive && !f
      world.booths[0].parentElement!.toggleAttribute("data-on", show)
      if (show) placeBooths(camera, size.width, size.height)
    }
    u.sharpAt.value = far * s.focus
    u.sharpRange.value = far * 0.75
    u.blur.value = s.blur * 3
    const undo = l.frames === 0 ? plant.showAll() : null
    pipeline.render()
    undo?.()

    // the first frames are heavy: nobody is let in before the graphics card is through with them
    if (++l.frames === 3) void Promise.resolve((gl.backend as { device?: GPUDevice }).device?.queue.onSubmittedWorkDone()).then(onReady)
    const now = performance.now()
    const ms = now - l.last
    l.last = now
    // only at the brisk pace: at the calm one a frame is late on purpose
    if (story && l.frames > 60 && pace.current.gap === BRISK && l.gap === BRISK && gov.push(ms) === "lower") onSlow()
    l.gap = pace.current.gap
    const info = gl.info
    window.__world = {
      tier,
      backend: (gl.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? "webgpu" : "webgl2",
      ms: Math.min(ms, 1000) * 0.1 + (window.__world?.ms ?? ms) * 0.9,
      calls: info.render.drawCalls,
      triangles: info.render.triangles,
      frames: l.frames,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      moving,
    }
    if (document.visibilityState !== "visible") return
    // Home and the control room's plant are alive, at a calm pace while nobody does anything; behind a work page the world stops
    // once the camera has arrived.
    const led = moving || l.plan > 0 || l.frames < 4 || Math.abs(world.pointer.x - l.x) > 0.01
    const alive = story || world.busy || plant.trailMoves(world.trail) || (world.shown && world.view.kind === "place" && world.view.place === "control")
    if (led || alive) invalidate(led || now - pace.current.input < REST ? BRISK : CALM)
  }, 1)
  return null
}
