import {
  abs, cos, float, fract, hash, instanceIndex, max, mix, mx_noise_float, normalWorldGeometry, positionLocal, positionWorld, pow, reflector, sin,
  smoothstep, step, texture, uniform, vec2, vec3, cameraPosition, reflect, floor, vertexColor,
} from "three/tsl"
import {
  AdditiveBlending, BoxGeometry, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, EdgesGeometry,
  Group, InstancedMesh, LineBasicNodeMaterial, LineSegments, Object3D, RingGeometry, Matrix4, Mesh, MeshBasicNodeMaterial, MeshSSSNodeMaterial, MeshStandardNodeMaterial,
  PlaneGeometry, PointLight, RepeatWrapping, SpotLight, SRGBColorSpace, Vector3, HemisphereLight, type Material, type Node,
} from "three/webgpu"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { NUMBERS } from "@/content/story"
import { currentLook } from "@/lib/look"
import { asset, bytesOf } from "@/lib/asset"
import { P, phaseRate, stroke01 } from "../../sims/booth/kin.js"
import { BAY, carPaint, colors, GUN_X, HALF_W, pitLight, rimLight, solidMask, SPOT, stripLight, u, v3, type F, type V3 } from "./paint"
import { caustics, detail, fresnel, makeSurfaces, softShadow, surfaceMap, toView } from "./surface"
import { buildMist, pointCloud } from "./air"
import { armPose, pillarHeight, ROBOT, type RobotShape } from "./robot"
import { BOOTH_X, layers, LINE_Z, LINES, type State } from "./stations"
import type { Sign } from "./store"

// Builds the plant once: the clearcoat booth of the middle line in detail, its two neighbours and the other six booths
// simply, the inspection tunnel and the rework bay. pose() moves it to a state; nothing here reads the page.

const X0 = -5
const X1 = 7
const LINE_START = -40
const LINE_END = 26
const PITCH = P.pitch
const STORY_CAR = 2.8
const COAT_X = [-31.2, -15.2, GUN_X] // where the guns of a line's three booths stand (carPaint)
const FINISHED = 10.3 // where the inspection tunnel begins
const SHIFT = [2.2, 0, -2] // the three lines' cars do not stand side by side
const SHELL_Y = P.skidTop - 0.07
const RATE = phaseRate(P.nominal) * 0.55 // the guns' strokes per second, calmer than the real ones

/** What a page adds to the state: the signs of the control room, and the booth of the close-up. */
export type Extra = { signs: Record<string, Sign>; pulses: Record<string, number>; trail: { from: string; to: string | null } | null; close: { id: string; coat: string; speed: number } | null; flying: boolean; air: number }
export type BuildOptions = { air: number; reflection: number; shadow: number; softShadow: boolean; traffic: number; mist: number; points: number }
type Solids = Map<string, BufferGeometry>
type Level = "high" | "medium" | "low"
export type Models = { car: Group; carFar: Group; booth: Group; boothFar: Group; robot: Group; robotFar: Group; aisle: Group; level: Level }

/**
 * Every mesh under a node, one plain float geometry per material, in the axes of `base` (the files are quantised, which
 * merging cannot use). The colour attribute holds a surface's colour with its baked shading, and in alpha its metalness.
 */
function gather(roots: Object3D[], base?: Object3D): Solids {
  const parts = new Map<string, BufferGeometry[]>()
  const back = base ? new Matrix4().copy(base.matrixWorld).invert() : new Matrix4()
  for (const root of roots) root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const src = o.geometry as BufferGeometry
    const g = new BufferGeometry()
    for (const [name, size] of [["position", 3], ["normal", 3], ["color", 4]] as const) {
      const a = src.getAttribute(name)
      if (!a) continue
      const out = new Float32Array(a.count * size)
      for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k)
      g.setAttribute(name, new BufferAttribute(out, size))
    }
    g.setIndex(Array.from(src.index!.array))
    const key = (o.material as Material).name
    parts.set(key, [...(parts.get(key) ?? []), g.applyMatrix4(new Matrix4().multiplyMatrices(back, o.matrixWorld))])
  })
  return new Map([...parts].map(([k, v]) => [k, mergeGeometries(v)]))
}

/** `onShare` hears how much has arrived, 0 to 1. */
export async function loadModels(level: Level, onShare: (share: number) => void): Promise<Models> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const files: number[] = []
  const load = async (path: string) => {
    const n = files.push(0) - 1
    const arrived = (share: number) => {
      files[n] = share
      onShare(files.reduce((a, b) => a + b, 0) / files.length)
    }
    const { scene } = await loader.loadAsync(asset(`${path}.glb`), (e) => arrived(Math.min(1, e.loaded / bytesOf(`${path}.glb`))))
    arrived(1)
    scene.updateMatrixWorld(true)
    return scene
  }
  // the simplest level is always there: for the lines far away and for the X-ray's lines
  const NAMES = ["booth", "robot", "car"]
  const far = NAMES.map((n) => load(`models/world/${n}-low`))
  const own = level === "low" ? far : NAMES.map((n) => load(`models/world/${n}-${level}`))
  const front = load(`models/world/aisle-${level === "low" ? "low" : "medium"}`) // the finest version looks the same from the aisle
  const surfaces = makeSurfaces()
  const [booth, robot, car, boothFar, robotFar, carFar] = await Promise.all([...own, ...far])
  const aisle = await front
  await surfaces
  return { booth, robot, car, aisle, boothFar, robotFar, carFar, level }
}

function canvasTexture(size: [number, number], draw: (x: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement("canvas")
  ;[c.width, c.height] = size
  draw(c.getContext("2d")!)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(...repeat)
  }
  return t
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => clamp01(x) ** 2 * (3 - 2 * clamp01(x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z)

/** What draws the hall a second time, mirrored, and the floor that shows it. */
export type Reflection = { node: ReturnType<typeof reflector>["reflector"]; floor: Material }

export function buildWorld(models: Models, opt: BuildOptions) {
  const c = colors()
  const look = currentLook()
  const root = new Group()
  const disposables: { dispose(): void }[] = []
  const own = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x)
  const { solid, edge } = solidMask()
  const agentGlow = mix(v3(c.agent), v3(c.glow), u.plan).mul(edge).mul(2.6)

  const grain = own(surfaceMap("grain"))
  const brushed = own(surfaceMap("brushed"))
  const web = own(surfaceMap("web"))
  const wetSkin = own(surfaceMap("skin"))

  /** A solid surface that the X-ray can dissolve, with a normal, roughness and cavity map laid on by position. */
  const surface = (color: V3 | ReturnType<typeof vec3>, roughness: number, metalness: number, emissive?: unknown, map = metalness > 0.6 ? brushed : grain, relief = 0.03, uneven = 0.16) => {
    const m = own(new MeshStandardNodeMaterial({ metalness }))
    const d = detail(map, metalness > 0.6 ? 2.6 : 0.55, metalness > 0.6 ? 0.025 : relief)
    m.colorNode = (color as V3).mul(d.cavity.mul(0.06).add(0.94))
    m.normalNode = d.normal
    m.roughnessNode = d.rough.sub(0.5).mul(uneven).add(roughness).clamp(0.08, 1)
    m.maskNode = solid
    m.emissiveNode = emissive ? agentGlow.add(emissive as V3) : agentGlow
    return m
  }
  const glow = (color: V3 | ReturnType<typeof vec3>, strength: F | number) => {
    const m = own(new MeshBasicNodeMaterial())
    m.colorNode = (color as V3).mul(strength as F)
    return m
  }
  const mesh = (g: BufferGeometry, m: Material, parent: Object3D = root) => {
    const o = new Mesh(own(g), m)
    parent.add(o)
    return o
  }

  // ------------------------------------------------------------------ X-ray line views
  // light in the dark hall (added to the picture); ink on the daylit one, where the booth is first drawn as a plan (u.plan)
  const xrayLine = own(new LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }))
  // lines appear just behind the dissolving edge, and shimmer slowly along the booth
  const front = mix(float(-9), float(15), u.xray)
  const lineShare = smoothstep(0.1, -0.7, positionWorld.x.sub(front))
    .mul(sin(positionWorld.x.mul(1.7).sub(u.time.mul(1.6))).mul(0.09).add(0.24))
    .mul(smoothstep(0, 0.04, u.xray)).mul(u.plan.mul(2.2).add(1))
    .mul(mix(float(1), smoothstep(1.3, 1.1, abs(positionWorld.z)).mul(smoothstep(2.2, 2, positionWorld.y)).mul(smoothstep(0, 0.4, positionWorld.x)).mul(1.2).add(0.2), u.calm)) // the cars come forward
  xrayLine.colorNode = mix(v3(c.agent), v3(c.face).mul(0.45), u.plan).mul(lineShare)
  xrayLine.opacityNode = lineShare.mul(u.plan)
  const xrayViews: Object3D[] = []
  const found = new Map<BufferGeometry, EdgesGeometry>() // finding the edges is slow, and both robots have the same
  const edges = (g: BufferGeometry, angle: number, parent: Object3D) => {
    if (!found.has(g)) found.set(g, own(new EdgesGeometry(g, angle)))
    const l = new LineSegments(found.get(g), xrayLine)
    parent.add(l)
    xrayViews.push(l)
    return l
  }

  const sample = pointCloud()
  /** The X-ray's points on a shape, by share of the tier's number. */
  const points = (g: BufferGeometry, share: number, parent: Object3D) => {
    const o = own(sample(g, Math.round(opt.points * share))).object
    parent.add(o)
    xrayViews.push(o)
    return o
  }

  // ------------------------------------------------------------------ floor
  const uCar = uniform(0) // where the middle line's cars stand
  const grate = own(canvasTexture([128, 128], (x) => {
    x.fillStyle = "#fff"
    x.fillRect(0, 0, 128, 128)
    x.fillStyle = "#000"
    for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) x.fillRect(i * 32 + 3, j * 16 + 3, 26, 10)
  }, [1, 1]))
  const floorMat = own(new MeshStandardNodeMaterial({ metalness: 0 }))
  const laneZ = positionWorld.z.sub(positionWorld.z.div(LINE_Z).round().mul(LINE_Z))
  // a grating runs under the conveyor; the rest of the booth floor is pale, sealed and polished
  const here = smoothstep(5, 5.5, abs(positionWorld.z.sub(u.focus.y))).mul(u.veil).oneMinus() // no floor markings where a booth is hidden
  const inBooth = here.mul(smoothstep(2.5, 2.46, abs(laneZ)).mul(smoothstep(X0 - 0.02, X0 + 0.02, positionWorld.x)).mul(smoothstep(X1 + 0.02, X1 - 0.02, positionWorld.x)).mul(smoothstep(12.5, 12, abs(positionWorld.z)))) as F
  const inBay = smoothstep(12.5, 12, abs(positionWorld.z)).mul(here).mul(smoothstep(1.27, 1.25, abs(laneZ))).mul(smoothstep(X0 - 0.02, X0 + 0.02, positionWorld.x)).mul(smoothstep(X1 + 0.02, X1 - 0.02, positionWorld.x)) as F
  const holes = texture(grate, positionWorld.xz.mul(vec2(1.6, 1.6))).r.oneMinus().mul(inBay) as F
  const worn = mx_noise_float(positionWorld.mul(vec3(0.7, 1, 2.3))).mul(0.5).add(0.5) as F
  const eye = cameraPosition.sub(positionWorld).normalize()
  const skin = detail(grain, 0.42, 0.05)
  const near = smoothstep(15, 5, positionWorld.distance(cameraPosition)) as F // fine relief far away only flickers
  // the grating's bars are bevelled: tilt the surface toward each hole's edge
  const cell = fract(positionWorld.xz.mul(vec2(1.6 * 4, 1.6 * 8))).sub(0.5)
  const bevel = vec3(smoothstep(0.34, 0.5, abs(cell.x)).mul(cell.x.sign()), 0, smoothstep(0.3, 0.5, abs(cell.y)).mul(cell.y.sign())).mul(inBay.mul(near).mul(0.5))
  const floorN = skin.world.add(bevel).normalize() as unknown as V3
  floorMat.normalNode = toView(floorN)
  // contact shadow: darkest under a body and in the corner of the booth's back wall (every tier has this one)
  const along = fract(positionWorld.x.sub(uCar).div(PITCH).add(0.5)).sub(0.5).mul(PITCH)
  const under = smoothstep(1.7, 0.2, vec2(max(abs(along).sub(1.75), 0), max(abs(laneZ).sub(0.55), 0)).length()).mul(smoothstep(4.5, 4.4, abs(positionWorld.z))) as F
  const corner = smoothstep(0.7, 0, positionWorld.z.add(HALF_W).abs()).mul(smoothstep(X0 - 0.4, X0, positionWorld.x)).mul(smoothstep(X1 + 0.4, X1, positionWorld.x)) as F
  const contact = under.mul(0.6).oneMinus().mul(corner.mul(0.55).oneMinus()) as F
  // the grating is galvanised steel, lighter than the epoxy around it
  const lines = smoothstep(0.05, 0.035, abs(abs(laneZ).sub(1.36))).mul(inBooth) // painted edge of the working lane
  const epoxy = mix(mix(v3(c.ground).mul(2).add(0.012), vec3(0.42, 0.43, 0.435), u.day), vec3(0.4, 0.4, 0.405), inBooth.mul(u.xray.mul(0.94).oneMinus()))
  floorMat.colorNode = mix(epoxy, v3(c.face).mul(0.7), lines.mul(u.xray.oneMinus())).mul(holes.mul(0.85).oneMinus()).mul(skin.cavity.mul(0.05).add(0.95)).mul(contact)
  const floorRough = mix(float(0.24), float(0.34), worn).add(skin.rough.sub(0.5).mul(0.12)).clamp(0.12, 0.9) as F
  floorMat.roughnessNode = floorRough
  // water under the grating, half a metre down: the light web shifts against the bars as the eye moves
  const pit = positionWorld.xz.sub(eye.xz.div(eye.y.max(0.15)).mul(0.5))
  const water = mix(vec3(1, 0.985, 0.97), v3(c.glow), 0.4).mul(caustics(web, pit as never, 0.6)).mul(holes).mul(u.key).mul(u.xray.oneMinus()).mul(smoothstep(0.02, 0.3, eye.y)).mul(smoothstep(12.5, 12, abs(positionWorld.z))).mul(near.mul(0.6).add(0.4)).mul(0.16)
  const graze = pow(float(1).sub(eye.y.max(0)), 3) as F
  let reflection: Reflection | null = null
  if (opt.reflection > 0) {
    const mirror = reflector({ resolutionScale: opt.reflection, bounces: false, generateMipmaps: true })
    mirror.target.rotateX(-Math.PI / 2)
    reflection = { node: mirror.reflector, floor: floorMat }
    root.add(mirror.target)
    // epoxy is not a mirror: the picture bends with the normal map, blurs with the roughness map, and fades when you
    // look straight down
    mirror.uvNode = mirror.uvNode!.add(floorN.xz.mul(0.07)) as typeof mirror.uvNode
    const image = mirror.level(floorRough.sub(0.18).max(0).mul(6.5)).rgb
    floorMat.emissiveNode = image.mul(graze.mul(0.66).add(0.1)).mul(mix(float(1), float(0.34), u.day)).mul(holes.mul(0.8).oneMinus()).mul(contact).add(water)
  } else {
    floorMat.emissiveNode = stripLight(positionWorld as unknown as V3, reflect(eye.negate(), floorN) as unknown as V3, 0.05).mul(graze.mul(0.3).add(0.03)).mul(contact).add(water)
  }
  // the detailed booth has a real grating over real water; elsewhere, and on phones, it is painted on
  const realPit = models.level !== "low"
  if (realPit) floorMat.maskNode = inBay.greaterThan(0.5).and(abs(positionWorld.z).lessThan(4.5)).not()
  const ground = mesh(new PlaneGeometry(150, 110).rotateX(-Math.PI / 2), floorMat)
  ground.receiveShadow = true

  // ------------------------------------------------------------------ the detailed booth, in layers that can separate
  const layer = (name: string) => {
    const g = new Group()
    g.name = name
    root.add(g)
    return g
  }
  const walls = layer("walls")
  const ceiling = layer("ceiling")
  const lights = layer("lights")
  const pipes = layer("pipes")
  const machines = layer("machines")
  const L = X1 - X0

  // shapes, colours and shading come from Blender (scripts/models/blender/booth.py); lamps, glass, cloth and water get
  // their light here
  const node = (name: string, far = false) => (far ? models.boothFar : models.booth).getObjectByName(name)!
  const mirrored = stripLight(positionWorld as unknown as V3, reflect(eye.negate(), normalWorldGeometry) as unknown as V3, 0.1)
  /** Painted panels and steel in one material: the model's own colour, shading and metalness. */
  const modelled = (gloss: number, emissive?: V3) => {
    const vc = vertexColor() as unknown as Node<"vec4">
    const m = surface(vc.rgb as unknown as V3, 0.36, 0, emissive ? mirrored.mul(gloss).add(emissive) : mirrored.mul(gloss), grain, 0.008, 0.05) // new paint: almost even
    m.metalnessNode = vc.a.mul(0.75)
    return m
  }
  const solidMat = modelled(0.07)
  const steelMat = surface(vec3(0.62, 0.63, 0.64), 0.32, 0.15)
  const darkMat = surface(vec3(0.27, 0.275, 0.28), 0.38, 0.1)
  const bayTint = mix(v3(c.flop), v3(c.glow), step(0.5, fract(floor(positionWorld.x.add(5).div(BAY)).mul(0.5))))
  const lit = (color: V3, strength: F) => {
    const m = glow(color, strength)
    m.maskNode = solid
    return m
  }
  const wallTube = lit(vec3(1, 0.99, 0.98) as unknown as V3, u.wall.mul(1.7).add(0.05) as F)
  const trayMat = lit(mix(vec3(0.95, 0.97, 1), bayTint, 0.16) as unknown as V3, u.wall.mul(0.95).add(0.05) as F)
  const ceilingLamp = lit(vec3(1, 0.985, 0.97) as unknown as V3, u.key.mul(2.6) as F)
  const lowStrip = lit(v3(c.face) as unknown as V3, u.wall.mul(1.8) as F)
  // the filter cloth scatters the lamps' light inside itself: a soft glow that dies away from each strip
  const fromLamp = laneZ.sub(1.05).abs().min(laneZ.add(1.05).abs()) as F
  const clothGlow = vec3(1, 0.95, 0.89).mul(fromLamp.mul(-2.4).exp()).add(0.35).mul(detail(grain, 1.3, 0).cavity.mul(0.08).add(0.92)).mul(u.key).mul(0.5)
  const cloth = surface(vertexColor().rgb.mul(0.55) as unknown as V3, 0.9, 0, clothGlow, grain, 0.08)
  const overhead = modelled(0.07)
  overhead.maskNode = cloth.maskNode = solid.and(fract(sin(floor(positionWorld.mul(24)).dot(vec3(12.99, 78.23, 37.72))).mul(43758.5)).greaterThan(u.open.mul(1.02).sub(0.01)))
  const glassMat = own(new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, metalness: 0, roughness: 0.35 }))
  glassMat.colorNode = vec3(0.7, 0.78, 0.8)
  glassMat.emissiveNode = mirrored.mul(0.3)
  glassMat.opacityNode = fresnel(normalWorldGeometry as unknown as V3, 3).mul(0.5).add(0.1)
  glassMat.maskNode = solid
  const pitShine = mix(vec3(1, 0.985, 0.97), v3(c.glow), 0.4).mul(caustics(web, positionWorld.xz as never, 0.6)).mul(u.key).mul(0.5)
  const pitWater = surface(vec3(0.03, 0.1, 0.11), 0.08, 0)
  // paint lines: what the process specialist looks at. Paint runs through them in pulses, each line in its own time
  const lineNo = positionWorld.y.sub(2.86).div(0.12).round().clamp(0, 2)
  const beat = fract(positionWorld.x.mul(0.45).sub(u.time.mul(0.5)).add(lineNo.mul(0.33)))
  const flow = smoothstep(0.35, 0.5, beat).mul(smoothstep(0.72, 0.5, beat))
  const pipeMat = modelled(0.12, v3(c.agent).mul(flow.mul(2.6).add(0.3)).mul(u.proc) as unknown as V3)

  type Built = [string, BufferGeometry]
  const build = (into: Group, names: string[], solidParts: Material = solidMat, lamp: Material = wallTube, outlined = names, cloud = 0) => {
    const mats: Record<string, Material> = { Solid: solidParts, Lamp: lamp, LampBox: trayMat, Strip: lowStrip, FilterCloth: cloth, Glass: glassMat, Water: pitWater }
    const parts: Built[] = [...gather(names.map((n) => node(n)))]
    for (const [name, g] of parts) mesh(g, mats[name], into).receiveShadow = name === "Solid" || name === "Water"
    for (const [name, g] of gather(outlined.map((n) => node(n, true)))) {
      edges(g, 35, into)
      if (name === "Solid" && cloud) points(g, cloud, into)
    }
    return parts.map(([name, g]): [string, BufferGeometry, Material] => [name, g, mats[name]])
  }
  // the neighbour booth of chapter 4 is the same model
  const wallParts = build(walls, ["Walls", "WallSteel", "WallGlass"], solidMat, wallTube, undefined, 1)
  const signs = new Group()
  walls.add(signs)
  build(signs, ["Signs"])
  const ceilingParts = build(ceiling, ["CeilingFrame", "FilterCushions"], overhead, wallTube, undefined, 0.5)
  const lightParts = build(lights, ["CeilingLamps", "LowStrip"], solidMat, ceilingLamp)
  const pipeParts = build(pipes, ["Pipes"], pipeMat, wallTube, undefined, 0.4)
  build(pipes, ["CableTray"])
  // the floor and what is under it stay solid in the X-ray
  const pitMat = modelled(0.07)
  pitMat.maskNode = pitWater.maskNode = null
  pitMat.emissiveNode = mirrored.mul(0.07)
  pitWater.emissiveNode = pitShine // without the X-ray's glowing edge: what never dissolves would glow all over
  if (realPit) build(root, ["Grating", "Pit", "PitWater"], pitMat, wallTube, ["PitWater"]) // the bars' own lines would merge into a white slab

  // ------------------------------------------------------------------ conveyors, in lengths of 6 m
  const m4 = new Matrix4()
  const LENGTHS = (LINE_END - LINE_START) / PITCH
  const instanced: InstancedMesh[] = []
  const repeat = (g: BufferGeometry, m: Material, count: number) => {
    const o = new InstancedMesh(own(g), m, count)
    o.frustumCulled = false
    root.add(o)
    instanced.push(o)
    return o
  }
  const solidOf = (names: string[], far = false) => gather(names.map((n) => node(n, far))).get("Solid")!
  // in and around the booth in full, elsewhere in the simplest version
  const NEAR = 10
  const starts = Array.from({ length: LENGTHS }, (_, i) => LINE_START + i * PITCH)
  const inView = starts.filter((x) => Math.abs(x + PITCH / 2 - 1) < NEAR)
  const beyond = starts.filter((x) => !inView.includes(x))
  const track = ["Conveyor", "Rollers"]
  const conveyor = repeat(solidOf(track), solidMat, inView.length)
  conveyor.castShadow = conveyor.receiveShadow = true
  const chain = repeat(solidOf(["Chain"]), solidMat, inView.length)
  inView.forEach((x, i) => {
    conveyor.setMatrixAt(i, m4.makeTranslation(x, 0, 0))
    chain.setMatrixAt(i, m4)
  })
  const restConveyor = repeat(solidOf(track, true), solidMat, beyond.length)
  beyond.forEach((x, i) => restConveyor.setMatrixAt(i, m4.makeTranslation(x, 0, 0)))
  const farConveyor = repeat(solidOf(track, true), solidMat, LENGTHS * 2)
  starts.forEach((x, i) => [-1, 1].forEach((side, k) => farConveyor.setMatrixAt(k * LENGTHS + i, m4.makeTranslation(x, 0, side * LINE_Z))))

  // ------------------------------------------------------------------ cars and skids, on all three lines
  const paint = own(carPaint(web, wetSkin))
  const perLine = opt.traffic
  const carPart = (name: string, far = false) => (far ? models.carFar : models.car).getObjectByName(name)!
  const cars = repeat(gather([carPart("Body")]).get("Paint")!, paint, perLine)
  const farCars = repeat(gather([carPart("BodyFar", true)]).get("Paint")!, paint, perLine * 3)
  cars.receiveShadow = farCars.receiveShadow = true
  // shadows are soft: the simplest shape casts them, unseen itself
  const unseen = own(new MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false }))
  const carShadows = repeat(gather([carPart("BodyFar", true)]).get("Paint")!, unseen, perLine)
  carShadows.castShadow = true
  const skids = repeat(solidOf(["Skid"]), solidMat, perLine)
  const farSkids = repeat(solidOf(["Skid"], true), solidMat, perLine * 3)
  skids.castShadow = skids.receiveShadow = true
  // the car in the tunnel is finished: glass, lamps, wheels and cabin join the painted body
  const carGlass = own(new MeshStandardNodeMaterial({ transparent: true, metalness: 0, roughness: 0.05 }))
  carGlass.colorNode = vec3(0.02, 0.025, 0.028)
  carGlass.emissiveNode = stripLight(positionWorld as unknown as V3, reflect(eye.negate(), normalWorldGeometry) as unknown as V3, 0.02).mul(0.3)
  carGlass.opacityNode = fresnel(normalWorldGeometry as unknown as V3, 3).mul(0.3).add(0.66)
  const carMats: Record<string, Material> = { Solid: solidMat, Paint: paint, Glass: carGlass, Lamp: glow(vec3(1, 0.98, 0.95), 1.6), Tail: glow(vec3(0.75, 0.02, 0.015), 1.2) }
  const finish = [...gather([carPart("Trim"), carPart("Panes")])].map(([name, g]) => repeat(g, carMats[name], 1))
  const moving = [cars, farCars, carShadows, skids, farSkids, ...finish]
  const hoodShape = gather([carPart("Hood")]).get("Paint")!
  const carEdges = own(new EdgesGeometry(gather([carPart("Lines", true)]).get("Paint")!, 32))
  const carShape = gather([carPart("BodyFar", true)]).get("Paint")!
  const carLines = [0, 1, 2].map(() => {
    const l = new LineSegments(carEdges, xrayLine)
    root.add(l)
    xrayViews.push(l)
    points(carShape, 1, l)
    return l
  })

  // the past: earlier cars stand in a row behind this one, each with the same defect in the same place. They come one
  // after the other with the scroll and never move, so nothing passes through the car that stands in the booth.
  const PAST = [1, 2, 3, 4].map((i) => -3.5 * i)
  const pastNo = positionWorld.z.div(-3.5).round().clamp(0, 4)
  const come = smoothstep(pastNo.sub(1), pastNo, u.hist.mul(4)) as F
  const ghostMat = own(new LineBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: AdditiveBlending }))
  ghostMat.colorNode = v3(c.agent)
  ghostMat.opacityNode = come.mul(pastNo.mul(-0.045).add(0.42))
  const ghosts = PAST.map((z) => {
    const g = new LineSegments(carEdges, ghostMat)
    g.position.z = z
    root.add(g)
    return g
  })
  const HOOD_Y = 0.98
  const markMat = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, fog: false }))
  markMat.colorNode = vec3(1, 0.05, 0.035).mul(1.5)
  markMat.opacityNode = come.mul(u.hist.mul(6).min(1))
  const pastMarks = mesh(mergeGeometries([0, ...PAST].map((z) => new RingGeometry(0.15, 0.185, 48).rotateX(-Math.PI / 2).translate(SPOT[0], HOOD_Y, z + SPOT[1]))), markMat)

  // ------------------------------------------------------------------ robots
  const robotMat = (() => {
    // paint robots wear covers: light from behind scatters through them (three's subsurface material), and the
    // coloured walls draw their edges
    const m = own(new MeshSSSNodeMaterial({ metalness: 0.05 }))
    const d = detail(grain, 1.1, 0.035)
    const vc = vertexColor() as unknown as Node<"vec4">
    m.colorNode = vc.rgb.mul(d.cavity.mul(0.12).add(0.88))
    m.metalnessNode = vc.a.mul(0.75)
    m.normalNode = d.normal
    m.roughnessNode = d.rough.mul(0.4).add(0.25)
    m.thicknessColorNode = mix(vec3(1, 0.86, 0.72), v3(c.glow), 0.3)
    m.thicknessDistortionNode = float(0.35)
    m.thicknessAttenuationNode = float(0.12)
    m.thicknessPowerNode = float(3)
    m.thicknessScaleNode = float(4)
    m.maskNode = solid
    m.emissiveNode = agentGlow.add(rimLight(d.world).mul(0.7)).add(pitLight(web, d.world))
    return m
  })()
  const part = (name: string, far = false) => (far ? models.robotFar : models.robot).getObjectByName(name)!
  const J2 = part("J2").position.clone()
  const v1: [number, number] = [part("J3").position.y, part("J3").position.z]
  const v2: [number, number] = [part("J4").position.y, part("J4").position.z]
  const flange = part("J4").userData.flange as [number, number, number]
  /** One part in its joint's axes, and its X-ray lines. */
  const robotPart = (name: string, joint: string, far = false) => gather([part(name, far)], joint ? part(joint, far) : undefined).get("Solid")!
  const shift = new Matrix4().makeTranslation(-flange[0], -flange[1], -flange[2])
  const gunGeo = robotPart("Atomiser", "J4").applyMatrix4(shift)
  const gunLines = robotPart("Atomiser", "J4", true).applyMatrix4(shift)
  gunGeo.computeBoundingBox()
  const gunL = gunGeo.boundingBox!.max.x
  const gunMat = modelled(0.2, v3(c.agent).mul(u.equip).mul(sin(u.time.mul(3)).mul(0.25).add(0.75)).mul(1.6) as unknown as V3)
  const shape: RobotShape = { J2, v1, v2, flange }
  const pedH = pillarHeight(shape)
  const bodies = ([["Base", ""], ["Link1", "J2"], ["Link2", "J3"], ["Wrist", "J4"], ["Pillar", ""]] as const).map(([name, joint]) => ({ joint, solid: robotPart(name, joint), lines: robotPart(name, joint, true) }))
  const fanMat = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }))
  const fanLen = ROBOT.tipZ - P.body.w / 2 + 0.12
  const fanK = positionLocal.y.negate().div(fanLen).clamp(0, 1) as F
  const mist = mx_noise_float(positionLocal.mul(vec3(30, 9, 30)).add(vec3(0, u.time.mul(7), 0))).mul(0.5).add(0.6) as F
  fanMat.colorNode = mix(v3(c.face), v3(c.agent), u.equip)
  fanMat.opacityNode = float(1).sub(fanK).mul(0.55).add(0.06).mul(mist).mul(u.spray.max(u.equip.mul(0.9)))
  /** A robot whose gun works at x along `parent`; s says from which side. Only the booth's own are X-rayed. */
  const makeArm = (s: number, parent: Object3D, gunX: number, xrayed = true, bare = false) => {
    const robot = new Group()
    const joints = ["J2", "J3", "J4"].map((name) => {
      const g = new Group()
      g.name = name
      g.position.copy(part(name).position)
      return g
    })
    robot.add(joints[0])
    joints[0].add(joints[1])
    joints[1].add(joints[2])
    const place = (side: number, gunX: number, laneZ = 0) => {
      robot.rotation.y = (side * Math.PI) / 2
      robot.position.set(gunX - side * (J2.z - ROBOT.reach + flange[2]), pedH, laneZ + side * (ROBOT.tipZ + flange[0] + gunL))
    }
    place(s, gunX)
    parent.add(robot)
    const nodes: Object3D[] = [] // where its parts are, for the robots drawn all at once (`bare`: only that)
    bodies.forEach((b, i) => {
      const on = b.joint ? joints[Number(b.joint[1]) - 2] : robot
      const o = bare ? new Object3D() : mesh(b.solid, robotMat, on)
      if (bare) on.add(o)
      nodes.push(o)
      const parts: Object3D[] = [o]
      o.receiveShadow = true
      if (xrayed) {
        const shade = mesh(b.lines, unseen, on)
        shade.castShadow = true
        parts.push(shade, edges(b.lines, 32, on), points(b.lines, 0.12, on))
      }
      if (i === 4) for (const p of parts) p.position.y = -pedH // the pillar stands on the floor
    })
    const gun = new Group()
    gun.position.set(...flange)
    if (!bare) mesh(gunGeo, gunMat, gun)
    nodes.push(gun)
    if (xrayed) edges(gunLines, 32, gun)
    const fan = mesh(new ConeGeometry(0.17, fanLen, 32, 1, true).translate(0, -fanLen / 2, 0).scale(1, 1, 0.3), fanMat, gun)
    fan.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(-1, 0, 0), new Vector3(0, -1, 0)))
    fan.position.x = gunL
    joints[2].add(gun)
    return { joints, fan, robot, nodes, place }
  }
  const arms = [-1, 1].map((s) => makeArm(s, machines, GUN_X))
  // overhead reciprocator
  build(machines, ["Reciprocator"])
  const carriage = new Group()
  build(carriage, ["Carriage"])
  const topGun = mesh(gunGeo, gunMat, carriage)
  topGun.rotation.z = -Math.PI / 2
  topGun.position.set(P.top.x, P.top.y, 0)
  machines.add(carriage)

  // ------------------------------------------------------------------ downdraft air (what the environment specialist reads)
  const airMat = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }))
  const rnd = (k: number) => hash(instanceIndex.add(k * 7919)) as F
  const fall = fract(rnd(2).sub(u.time.mul(rnd(4).mul(0.06).add(0.07)))) as F
  const swirl = sin(u.time.mul(0.5).add(rnd(5).mul(40))).mul(0.06) as F
  airMat.positionNode = positionLocal.mul(vec3(1, mix(float(0.25), float(1.6), u.env), 1)).add(
    vec3(rnd(1).mul(L - 0.4).add(X0 + 0.2).add(swirl), fall.mul(3.3).add(0.05), rnd(3).mul(4.6).sub(2.3).add(cos(u.time.mul(0.4).add(rnd(6).mul(40))).mul(0.05))),
  )
  airMat.colorNode = mix(vec3(0.8, 0.79, 0.78), v3(c.agent).mul(1.5), u.env)
  airMat.opacityNode = smoothstep(0, 0.12, fall).mul(smoothstep(1, 0.85, fall)).mul(mix(u.key.mul(0.05), float(0.8), u.env)).mul(smoothstep(1.2, 3.5, positionWorld.distance(cameraPosition)))
  const air = new InstancedMesh(own(box(0.004, 0.1, 0.004)), airMat, opt.air)
  air.frustumCulled = false
  root.add(air)
  const mistCloud = own(buildMist(opt.mist))
  root.add(mistCloud.object)

  // ------------------------------------------------------------------ the stop: gate and beacon at the booth's exit
  const wait = uniform(0)
  const ok = uniform(0)
  const fail = uniform(0)
  const signal = v3(c.wait).mul(wait).add(v3(c.ok).mul(ok)).add(v3(c.fail).mul(fail))
  const gate = new Group()
  gate.position.set(5.75, 0, 0)
  root.add(gate)
  mesh(box(0.14, 1.25, 0.14, 0, 0.62, -1.35), steelMat, gate)
  /** Seen when it is lit; unlit it goes with the X-ray, like everything else. */
  const signalled = (dark: number, strength: number) => {
    const m = glow(signal.add(vec3(dark)), strength)
    m.transparent = true
    m.opacityNode = max(max(max(wait, ok), fail), u.xray.oneMinus())
    return m
  }
  const barrier = mesh(box(0.07, 0.1, 2.7, 0, 0, 1.35), signalled(0.03, 1.9), gate)
  barrier.position.set(0, 1.12, -1.35)
  mesh(new CylinderGeometry(0.03, 0.03, 1.6, 10).translate(0, 2.05, -1.35), steelMat, gate)
  mesh(new CylinderGeometry(0.12, 0.12, 0.3, 24).translate(0, 2.95, -1.35), signalled(0.02, 3.4), gate)
  const beacon = new PointLight(c.wait, 0, 14, 1.6)
  beacon.position.set(6, 2.7, -0.6)
  root.add(beacon)

  // ------------------------------------------------------------------ inspection tunnel
  const tunnel = new Group()
  root.add(tunnel)
  const ARCHES = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 10.5 + i * 1.5)
  const tube = glow(vec3(1, 0.985, 0.97), u.tunnel.mul(0.92).add(0.02) as F)
  const tops = new Group()
  const posts = new Group()
  tunnel.add(tops, posts)
  mesh(mergeGeometries(ARCHES.map((x) => box(0.36, 0.05, 3.7, x, 3.05, 0))), tube, tops)
  mesh(mergeGeometries(ARCHES.map((x) => box(0.5, 0.1, 4.3, x, 3.14, 0))), darkMat, tops)
  mesh(mergeGeometries(ARCHES.map((x) => box(0.36, 2.7, 0.05, x, 1.6, 2.05))), tube, posts)
  mesh(mergeGeometries(ARCHES.flatMap((x) => [box(0.5, 3.1, 0.1, x, 1.55, -2.14), box(0.5, 3.1, 0.1, x, 1.55, 2.14)])), darkMat, posts)
  // Eight arches, eight results: the back tube of each arch lies down as one bar, as long as its value
  // (RAIL is 100 %). All eight start at the same line.
  const RAIL = 5
  const RAIL_X = 12.2
  let written = 0 // how far the page has laid its own sharp bars and words over these (Results in Home.tsx)
  const uLaid = uniform(0)
  const barColor = [vec3(0.075, 0.08, 0.085) as unknown as V3, v3(c.ink) as unknown as V3] // as the page draws them
  const barMat = barColor.map((color) => glow(mix(vec3(1, 0.985, 0.97).mul(u.tunnel.mul(0.92).add(0.02)), color, uLaid) as unknown as V3, 1))
  const bars = NUMBERS.rows.flatMap((r, row) => {
    return [r.before, r.after].map((v, k) => {
      const y = 4.62 - row * 0.72 - k * 0.2
      return { o: mesh(box(1, 1, 0.05), barMat[k], tunnel), share: v.share, y, from: ARCHES[row * 2 + k], order: row * 2 + k }
    })
  })

  // ------------------------------------------------------------------ rework bay: a hood, sanded and half resprayed
  const rework = new Group()
  rework.position.set(34, 0, 0)
  root.add(rework)
  // A cluster of craters, sanded out with soft edges: dull clearcoat, then primer, then a little bare metal in the middle.
  const spot = positionLocal.xy.sub(vec2(0.12, -0.03))
  // uneven edges come from the paint's own texture: calculated noise here made the page load a second longer
  const uneven = texture(wetSkin, positionLocal.xy.mul(0.7)).a.sub(0.5)
  const away = spot.mul(vec2(0.78, 1.12)).length().add(uneven.mul(0.1)) as F
  const reach = smoothstep(0, 0.3, u.mend).mul(0.34) as F
  const layerOf = (inner: number, soft: number) => smoothstep(0, -soft, away.sub(reach.sub(inner))) as F
  const dull = layerOf(0, 0.06)
  const hoodMat = own(carPaint(web, wetSkin, smoothstep(0.2, 0.06, away).mul(3.2).mul(dull.oneMinus()) as F, 1.7))
  const uCover = uniform(0) // how far the respray has come
  {
    const wetColor = hoodMat.colorNode as V3
    const wetGlow = hoodMat.emissiveNode as V3
    // the new coat comes from the left as droplets that close to a film (u.mend)
    const drops = texture(wetSkin, positionLocal.xy.mul(2.4)).b
    const cover = smoothstep(drops.mul(0.8), drops.mul(0.8).add(0.5), smoothstep(0.32, -0.32, positionLocal.x.sub(uCover).add(uneven.mul(0.5))).mul(1.35)) as F
    const open = cover.oneMinus()
    const scuffed = dull.mul(open) as F
    const primed = layerOf(0.1, 0.05).mul(open) as F
    const metal = layerOf(0.21, 0.04).mul(open) as F
    // sanding marks: fine circles that catch the light
    const marks = texture(brushed, vec2(spot.length().mul(3), spot.x.mul(0.4))).r.sub(0.5).mul(2) as F
    const grey = wetColor.dot(vec3(0.3, 0.5, 0.2))
    const matt = mix(wetColor, vec3(grey, grey, grey), 0.35).mul(0.8).add(0.012)
    hoodMat.colorNode = mix(mix(mix(wetColor, matt, scuffed), vec3(0.15, 0.152, 0.156), primed), vec3(0.075, 0.077, 0.08), metal).mul(marks.mul(0.16).mul(scuffed).add(1))
    hoodMat.emissiveNode = wetGlow.mul(scuffed.mul(0.8).oneMinus()).mul(primed.oneMinus()).add(stripLight(positionWorld as unknown as V3, reflect(eye.negate(), normalWorldGeometry) as unknown as V3, 0.3).mul(metal).mul(marks.mul(0.5).add(1)).mul(0.1))
    hoodMat.clearcoatNode = scuffed.oneMinus()
    hoodMat.metalnessNode = mix(mix(float(0.55), float(0), primed), float(0.3), metal)
    hoodMat.roughnessNode = mix(mix(float(0.43), float(0.7), scuffed), float(0.42), metal).add(marks.mul(0.08).mul(scuffed))
  }
  const panel = mesh(hoodShape, hoodMat, rework)
  panel.position.set(0, 1.35, 0)
  panel.rotation.set(-0.5, 0.42, 0, "YXZ")
  panel.castShadow = true
  mesh(mergeGeometries([box(0.05, 1.2, 0.05, -0.55, 0.6, -0.12), box(0.05, 1.2, 0.05, 0.55, 0.6, -0.12), box(1.3, 0.05, 0.7, 0, 0.05, -0.1), box(1.2, 0.05, 0.05, 0, 1.05, -0.14)]), steelMat, rework)
  // a robot sprays the panel again
  const station = new Group()
  station.rotation.y = -0.95
  rework.add(station)
  const mender = makeArm(1, station, 0, false)
  const menderFan = own(fanMat.clone()) as MeshBasicNodeMaterial
  const uMender = uniform(0)
  menderFan.colorNode = v3(c.face)
  menderFan.opacityNode = float(1).sub(fanK).mul(0.55).add(0.06).mul(mist).mul(uMender)
  mender.fan.material = menderFan
  const lampBar = mesh(box(2.2, 0.06, 0.16), glow(vec3(1, 0.97, 0.93), 3), rework)
  lampBar.position.set(0.2, 3.0, 0.9)
  const reworkLight = new SpotLight("#fff4e8", 0, 9, 0.7, 0.8, 1.6)
  reworkLight.position.set(34.8, 3.4, 2.4)
  reworkLight.target = panel
  // the lamp stays in the scene (dark when unused): adding a light later would recompile every material
  root.add(reworkLight)

  // ------------------------------------------------------------------ the other eight booths
  const plant = new Group()
  root.add(plant)
  const spots: { x: number; z: number; id: string; main: boolean }[] = []
  LINES.forEach((z, li) => BOOTH_X.forEach((x, bi) => spots.push({ x, z, id: `BOOTH-0${li * 3 + bi + 1}`, main: z === 0 && bi === 2 })))
  const others = spots.filter((s) => !s.main)
  // One lamp material for all booths; the one a scenario card points at is found by its place. Every material and mesh of its
  // own costs loading time, so the booths are merged too.
  const litAt = uniform(new Vector3(0, 0, 0)) // x and z of that booth, and how far its lamps have changed colour
  const isLit = step(abs(positionWorld.x.sub(litAt.x)), 6.5).mul(step(abs(positionWorld.z.sub(litAt.y)), 3)).mul(litAt.z) as F
  const lamps = glow(mix(vec3(1, 0.985, 0.97), v3(c.face), isLit), isLit.mul(1.4).add(1.5) as F)
  /** The booth behind the main one, seen from the aisle in chapter 4: the same model, with a window wall on the near side. */
  const next = new Group()
  next.position.z = -LINE_Z
  plant.add(next)
  const nextCeiling = new Group()
  next.add(nextCeiling)
  {
    const place = (parts: [string, BufferGeometry, Material][], into: Group) => parts.forEach(([, g, m]) => into.add(new Mesh(g, m)))
    place([...wallParts, ...pipeParts, ...lightParts.map(([n, g, m]): [string, BufferGeometry, Material] => [n, g, n === "Lamp" ? lamps : m])], next)
    place(ceilingParts, nextCeiling)
  }
  // the simplest version of the same model for the rest: the front row and the middle line, which can stand in the way, and the back
  const inTheWay = new Group()
  const behind = new Group()
  plant.add(inTheWay, behind)
  const farMats: Record<string, Material> = { Solid: solidMat, Lamp: lamps, LampBox: trayMat, Strip: lowStrip, Glass: glassMat }
  for (const [name, g] of gather(["Walls", "WallSteel", "WallGlass", "CeilingLamps", "LowStrip"].map((n) => node(n, true)))) {
    for (const [into, row] of [[inTheWay, others.filter((s) => s.z >= 0)], [behind, others.filter((s) => s.z < 0 && s.x !== 1)]] as const)
      mesh(mergeGeometries(row.map((s) => g.clone().translate(s.x - 1, 0, s.z))), farMats[name], into)
    g.dispose()
  }
  // their floor grating, spray gantry and pipes, seen from above only: part of the same material, so no booth looks empty
  if (realPit) {
    const g = solidOf(["Grating", "Reciprocator", "Pipes"], true)
    mesh(mergeGeometries(others.map((s) => g.clone().translate(s.x - 1, 0.03, s.z))), solidMat, inTheWay)
    g.dispose()
  }

  // ------------------------------------------------------------------ the control room's signs: a frame on the floor round a booth
  // Nine frames in one mesh; each takes its colour from its points.
  const frame = [box(13.4, 0.02, 0.3, 0, 0, 3.05), box(13.4, 0.02, 0.3, 0, 0, -3.05), box(0.3, 0.02, 5.8, 6.55, 0, 0), box(0.3, 0.02, 5.8, -6.55, 0, 0), box(12.8, 0.01, 5.8)]
  const PER = frame.map((g) => g.getAttribute("position").count)
  const frames = mergeGeometries(spots.flatMap((s) => frame.map((g) => g.clone().translate(s.x, 0.03, s.z))))
  const frameColor = new BufferAttribute(new Float32Array(frames.getAttribute("position").count * 4), 4)
  frames.setAttribute("color", frameColor)
  const uSigns = uniform(0)
  const signMat = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false }))
  const signColor = vertexColor() as unknown as Node<"vec4">
  signMat.colorNode = signColor.rgb.mul(0.8) // a deeper colour than a lamp: this is paint on a daylit floor
  signMat.opacityNode = signColor.a.mul(uSigns)
  const floorSigns = mesh(frames, signMat, plant)
  const shownSign = spots.map(() => ({ color: new Color(), k: 0, beat: 0 }))
  const signsAt = (extra: Extra, dt: number, time: number) => {
    let p = 0
    spots.forEach((s, i) => {
      const now = shownSign[i]
      const sign = extra.signs[s.id] ?? null
      // a step has just arrived: the floor of the booth lights up once
      const age = (performance.now() - (extra.pulses[s.id] ?? -1e9)) / 1000
      now.beat = age < 1.4 ? 1 - age / 1.4 : 0
      if (sign || now.beat) now.color.lerp(sign === "wait" ? c.wait : sign === "fail" ? c.fail : c.agent, now.k < 0.02 ? 1 : 1 - Math.exp(-6 * dt))
      now.k += ((sign ? 1 : 0) - now.k) * (1 - Math.exp(-5 * dt))
      const breath = sign === "run" ? 0.75 + 0.25 * Math.sin(time * 4) : 1
      PER.forEach((count, part) => {
        const a = part < 4 ? now.k * breath : now.beat * 0.5 // inside the frame the floor stays clean, but for a new step
        for (let n = 0; n < count; n++, p++) frameColor.setXYZW(p, now.color.r, now.color.g, now.color.b, a)
      })
    })
    frameColor.needsUpdate = true
  }

  // ------------------------------------------------------------------ the knowledge graph's trail: its first and its last booth as lines of light
  const outline = own(new EdgesGeometry(mergeGeometries([...gather(["Walls", "WallSteel"].map((n) => node(n, true))).values()].map((g) => g.clone().translate(-1, 0, 0))), 28))
  const ends = [c.agent, c.glow].map((color) => {
    const lit = uniform(0)
    const m = own(new LineBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor }))
    m.colorNode = v3(color).mul(lit)
    const lines = new LineSegments(outline, m)
    plant.add(lines)
    return { lines, lit, id: null as string | null }
  })
  const trailAt = (trail: Extra["trail"], dt: number) =>
    ends.forEach((end, i) => {
      const id = (i ? trail?.to : trail?.from) ?? null
      const at = spots.find((s) => s.id === end.id)
      // it goes out where it was before it lights up somewhere else
      end.lit.value += ((id && id === end.id ? 0.55 : 0) - end.lit.value) * (1 - Math.exp(-7 * dt))
      if (id !== end.id && end.lit.value < 0.03) end.id = id
      if (at) end.lines.position.set(at.x, 0, at.z)
      end.lines.visible = Boolean(at) && end.lit.value > 0.002
    })
  /** The lines still change while the camera rests. */
  const trailMoves = (trail: Extra["trail"]) => ends.some((end, i) => ((i ? trail?.to : trail?.from) ?? null) !== end.id || Math.abs(end.lit.value - (end.id ? 0.55 : 0)) > 0.005)

  // Every other booth has its own pair of robots at work, seen from above. The aisle's instruments stand where one of them would.
  const crew = others.flatMap((s, i) => [-1, 1].filter((side) => !(side === 1 && s.z < 0 && s.x === 1)).map((side) => ({ booth: i, side })))
  const rig = makeArm(1, new Group(), 0, false, true)
  const crewParts = [...bodies.map((b) => b.lines), gunLines].map((g) => repeat(g, solidMat, crew.length)) // the conveyors' material: another one would cost loading time
  const sprayMat = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }))
  const coatNo = positionWorld.x
  sprayMat.colorNode = mix(mix(vec3(0.42, 0.43, 0.45), v3(c.face), step(-23, coatNo)), vec3(1, 1, 1), step(-7, coatNo))
  sprayMat.opacityNode = fanK.oneMinus().mul(0.8).add(0.25).mul(mist)
  const crewFans = repeat(rig.fan.geometry.clone().scale(2.6, 1.1, 5), sprayMat, crew.length)
  const NONE = new Matrix4().makeScale(0, 0, 0)
  const crewAt = (carsAt: (z: number) => number[], at: number) => {
    crew.forEach(({ booth, side }, k) => {
      const s = others[booth]
      const gunX = COAT_X[BOOTH_X.indexOf(s.x)]
      const angles = armPose(stroke01(at + booth * 0.37), shape)
      angles.forEach((a, n) => (rig.joints[n].rotation.x = a))
      rig.place(side, gunX, s.z)
      rig.robot.updateMatrixWorld(true)
      rig.nodes.forEach((n, p) => crewParts[p].setMatrixAt(k, n.matrixWorld))
      const busy = carsAt(s.z).some((x) => Math.abs(x - gunX) < P.body.l / 2)
      crewFans.setMatrixAt(k, busy ? rig.fan.matrixWorld : NONE)
    })
    for (const o of [...crewParts, crewFans]) o.instanceMatrix.needsUpdate = true
  }

  // ------------------------------------------------------------------ what the four windows show (blender/aisle.py)
  const WINDOWS = [-3.5, -0.5, 2.5, 5.5]
  const uLamp = uniform(0) // the signal lamp: a person is asked
  const uLog = uniform(0)
  const signalMat = glow(mix(v3(c.wait).mul(0.35), v3(c.wait).mul(1.9), uLamp) as unknown as V3, 1)
  const aisleNode = (name: string) => models.aisle.getObjectByName(name)!
  const stand = (names: string[], pivot = "") => {
    const g = new Group()
    const base = pivot ? aisleNode(`${pivot}Pivot`) : undefined
    if (base) g.position.copy(base.position)
    const mats: Record<string, Material> = { Solid: solidMat, Lamp: wallTube, Glass: glassMat, Signal: signalMat }
    for (const [name, geo] of gather(names.map(aisleNode), base)) mesh(geo, mats[name], g)
    next.add(g)
    return g
  }
  stand(["Front", "FrontSteel", "FrontGlass", "Sorter", "Terminal", "GantryRails", "Station", "Signal"])
  const flap = stand(["Flap"], "Flap")
  const pucks = [stand(["PuckLow"], "PuckLow"), stand(["PuckHigh"], "PuckHigh")]
  const gantry = stand(["Gantry"], "Gantry")
  const needle = stand(["Needle"], "Needle")
  const inspected = mesh(hoodShape, paint, next)
  inspected.position.set(WINDOWS[3] - 0.5, 1.3, 1.42)
  inspected.rotation.set(-0.62, 0.12, 0, "YXZ")
  inspected.scale.setScalar(0.82)

  let redraw = () => {}
  // everything written on them is one picture: the log, the gauge's face and the chutes' names
  {
    const SCREEN = [1456, 752]
    const draw = (x: CanvasRenderingContext2D) => {
      const ink = (col: Color, a = 1) => `rgba(${[col.r, col.g, col.b].map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))).join()},${a})`
      const write = (text: string, px: number, py: number, font: string, fill: string) => {
        x.font = `${font} 'Geist Variable', sans-serif`
        x.fillStyle = fill
        x.fillText(text, px, py)
        return x.measureText(text).width
      }
      x.fillStyle = ink(c.ground)
      x.fillRect(0, 0, SCREEN[0], SCREEN[1])
      write("Equipment specialist, tool log", 64, 100, "600 50px", ink(c.light, 0.8))
      ;["get_maintenance_history", "get_booth_defect_mix"].forEach((name, i) => {
        const y = 150 + i * 150
        x.fillStyle = ink(c.agent, 0.14)
        x.beginPath()
        x.roundRect(56, y, SCREEN[0] - 112, 126, 20)
        x.fill()
        write(name, 170, y + 83, "600 62px", ink(c.light))
        write("valid", SCREEN[0] - 260, y + 82, "600 54px", ink(c.agent))
        x.strokeStyle = ink(c.agent)
        x.lineWidth = 12
        x.lineCap = x.lineJoin = "round"
        x.beginPath()
        x.moveTo(92, y + 66)
        x.lineTo(110, y + 84)
        x.lineTo(142, y + 44)
        x.stroke()
      })
      const w = write("\u201cIn my opinion the atomiser\u2026\u201d", 92, 560, "500 58px", ink(c.light, 0.62))
      x.strokeStyle = ink(c.light, 0.9)
      x.lineWidth = 5
      x.beginPath()
      x.moveTo(80, 541)
      x.lineTo(104 + w, 541)
      x.stroke()
      write("not used", SCREEN[0] - 320, 560, "600 54px", ink(c.light, 0.8))
      // the gauge
      const [gx, gy, r] = [150, 922, 148]
      x.fillStyle = "#f3f4f4"
      x.beginPath()
      x.arc(gx, gy, r, 0, 7)
      x.fill()
      const angle = (v: number) => (Math.PI / 180) * (150 + v * 240)
      x.lineCap = "butt"
      for (const [a, b, wide, col] of [[0, 0.9, 6, ink(c.ground, 0.55)], [0.9, 1, 26, ink(c.face)]] as const) {
        x.strokeStyle = col
        x.lineWidth = wide
        x.beginPath()
        x.arc(gx, gy, r - 22, angle(a), angle(b))
        x.stroke()
      }
      x.strokeStyle = ink(c.ground)
      for (let i = 0; i <= 20; i++) {
        const [q, long] = [angle(i / 20), i % 2 ? 10 : 20]
        x.lineWidth = i % 2 ? 2 : 4
        x.beginPath()
        x.moveTo(gx + Math.cos(q) * (r - 18), gy + Math.sin(q) * (r - 18))
        x.lineTo(gx + Math.cos(q) * (r - 18 - long), gy + Math.sin(q) * (r - 18 - long))
        x.stroke()
      }
      x.textAlign = "center"
      write("0.9", gx + 74, gy + 36, "700 38px", ink(c.ground))
      write("confidence", gx, gy + 82, "600 30px", ink(c.ground))
      // the chutes
      ;["Monitor", "Action"].forEach((name, i) => write(name, 560 + i * 460, 880, "650 96px", ink(c.ground)))
    }
    const faces = own(canvasTexture([1536, 1080], draw))
    redraw = () => {
      const x = (faces.image as HTMLCanvasElement).getContext("2d")!
      x.clearRect(0, 0, 1536, 1080)
      x.textAlign = "start"
      draw(x)
      faces.needsUpdate = true
    }
    const cut = (px: number, py: number, w: number, h: number, wide: number, cx: number, cy: number, z: number) => {
      const g = new PlaneGeometry(wide, (wide * h) / w).translate(cx, cy, z)
      const uv = g.getAttribute("uv")
      for (let n = 0; n < uv.count; n++) uv.setXY(n, (px + uv.getX(n) * w) / 1536, 1 - (py + (1 - uv.getY(n)) * h) / 1080)
      return g
    }
    const m = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false }))
    const t = texture(faces)
    // the log fills line by line, from the top
    const lineAt = smoothstep(2.6, 2.56, positionLocal.y.add(uLog.mul(1.25)).sub(-0.35)) as F
    const onScreen = step(abs(positionLocal.x.sub(WINDOWS[1])), 1) as F
    m.colorNode = mix(t.rgb, v3(c.ground), onScreen.mul(lineAt))
    m.opacityNode = t.a
    mesh(mergeGeometries([
      cut(0, 0, SCREEN[0], SCREEN[1], 1.82, WINDOWS[1], 1.815, 1.829),
      cut(2, 774, 296, 296, 0.56, WINDOWS[3] + 0.72, 1.7, 1.814),
      cut(360, 790, 400, 125, 0.56, WINDOWS[0] - 0.39, 1.08, 1.928),
      cut(820, 790, 400, 125, 0.56, WINDOWS[0] + 0.39, 1.08, 1.928),
    ]), m, next)
  }
  // The sorter: a piece leaves the hopper, the flap is already set for its kind, and it rolls to its chute. No model is asked.
  const KINDS = [0, 1, 0, 0, 1]
  const WAY = [[0, 2.47], [0, 2.2], [0.055, 1.98], [0.115, 1.86], [0.235, 1.68], [0.4, 1.5], [0.46, 1.36], [0.46, 1.07]]
  const sorterAt = (time: number) => {
    const k = Math.floor(time / 2.8)
    const t = time / 2.8 - k
    const kind = KINDS[k % KINDS.length]
    const before = KINDS[(k + KINDS.length - 1) % KINDS.length]
    const tilt = [-0.42, 0.42]
    flap.rotation.z = lerp(tilt[before], tilt[kind], smooth(t / 0.2))
    const way = clamp01((t - 0.22) / 0.62) ** 1.5 * (WAY.length - 1)
    const i = Math.min(WAY.length - 2, Math.floor(way))
    const side = kind ? 1 : -1
    pucks.forEach((p, n) => {
      p.visible = n === kind
      p.position.x = WINDOWS[0] + side * lerp(WAY[i][0], WAY[i + 1][0], way - i)
      p.position.y = lerp(WAY[i][1], WAY[i + 1][1], way - i)
      p.rotation.z = -side * way * 1.3
    })
  }
  const high = uniform(0) // the names read from above only
  // booth names over the conveyor after each booth, read from the line's end: all on one picture
  {
    const names = own(canvasTexture([512, 96 * spots.length], (x) => {
      x.fillStyle = "#fff"
      x.font = "600 64px 'Geist Variable', sans-serif"
      x.textBaseline = "middle"
      spots.forEach((s, i) => x.fillText(s.id, 4, 96 * i + 50))
    }))
    const m = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false }))
    m.colorNode = mix(v3(c.light), v3(c.ground), u.day)
    m.opacityNode = texture(names).a.mul(0.8).mul(high)
    mesh(mergeGeometries(spots.map((s, i) => {
      const g = new PlaneGeometry(6.4, 1.2)
      const uv = g.getAttribute("uv")
      for (let n = 0; n < uv.count; n++) uv.setY(n, 1 - (i + 1 - uv.getY(n)) / spots.length)
      return g.rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(s.x + L / 2 + 1.3, 0.75, s.z - 0.6)
    })), m, plant)
  }

  // ------------------------------------------------------------------ light on the solid things
  const hemi = new HemisphereLight("#eef3f8", "#8d9297", 0.55) // neutral, so white panels stay white
  // the key light: parallel rays with a soft shadow, kept to the booth and, from above, spread over the plant
  const keyLight = new DirectionalLight("#fff", 1)
  keyLight.position.set(-1.6, 7.4, -4.6) // from behind, so shadows fall toward the camera
  keyLight.target.position.set(1.6, 0, 0)
  const pool = smoothstep(-8, -3.5, positionWorld.x).mul(smoothstep(9.5, 5.5, positionWorld.x)).mul(smoothstep(6, 3, abs(positionWorld.z)))
  const uKey = uniform(0)
  const uPlant = uniform(0)
  ;(keyLight as DirectionalLight & { colorNode: unknown }).colorNode = vec3(1, 0.965, 0.93).mul(pool.mul(uKey).add(uPlant))
  if (opt.shadow) {
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(opt.shadow, opt.shadow)
    keyLight.shadow.bias = -0.0008
    keyLight.shadow.normalBias = 0.035
    keyLight.shadow.radius = 6
    Object.assign(keyLight.shadow.camera, { left: -8, right: 8, top: 5, bottom: -5, near: 1, far: 18 })
    if (opt.softShadow) (keyLight.shadow as typeof keyLight.shadow & { filterNode: unknown }).filterNode = softShadow(opt.shadow / 150)
  }
  const magenta = new PointLight(c.face, 0, 13, 1.5)
  magenta.position.set(-2.6, 2.1, -1.9)
  const violet = new PointLight(c.glow, 0, 13, 1.5)
  violet.position.set(5.4, 1.6, 3.4)
  const neighbour = new PointLight("#fff4ee", 0, 12, 1.4)
  neighbour.position.set(2.5, 3, -LINE_Z)
  root.add(hemi, keyLight, keyLight.target, magenta, violet, neighbour)

  // ------------------------------------------------------------------ pose
  const carX = Array.from({ length: perLine }, () => 0)
  const span = perLine * PITCH
  let phase = 0.2
  let run = 0 // how far the running plant has moved the lines, beyond the scroll
  let pace = 0 // m/s
  let line = 0
  /** In the middle of a flight the detailed booth takes a booth's place: its cars and robots go on where that one's were. */
  const swap = (id: string) => {
    const i = spots.findIndex((s) => s.id === id)
    const at = line + SHIFT[Math.floor(i / 3)] - (spots[i].x - 1)
    run = (((at % PITCH) + PITCH) % PITCH) + PITCH // one place further on, so that a car also stands ahead of the story's
    if (!spots[i].main) phase += others.indexOf(spots[i]) * 0.37
  }

  const pose = (s: State, dt: number, time: number, highlight: string | null, narrow: boolean, extra: Extra) => {
    // the close-up shows the booth's own coat and runs at its own line speed
    const close = extra.close
    u.coat.value = close ? GUN_X - COAT_X[["primer", "base", "clear"].indexOf(close.coat)] : 0
    gate.visible = !close // nobody is asked anything there, and its raised bar would cross the picture
    signs.visible = !close || close.id === "BOOTH-06" // the lettering on the wall is this booth's
    uSigns.value = s.signs
    floorSigns.visible = s.signs > 0.01
    if (floorSigns.visible) signsAt(extra, dt, time)
    trailAt(extra.trail, dt)
    const rate = close ? phaseRate(close.speed) : RATE
    u.time.value = time
    u.key.value = s.key
    u.wall.value = s.wall
    u.tunnel.value = s.tunnel
    u.studio.value = smooth(s.chart * 1.6)
    u.xray.value = s.xray
    u.day.value = s.day
    u.peel.value = s.peel
    u.spot.value = s.spot
    u.found.value = s.lap
    u.mend.value = s.mend
    uCover.value = lerp(-1.1, 1.3, smooth((s.mend - 0.36) / 0.32))
    u.crater.value = s.crater
    u.dust.value = s.dust
    u.run.value = s.run
    u.shade.value = s.shade
    u.env.value = s.env
    u.equip.value = s.equip
    u.proc.value = s.proc
    u.hist.value = s.hist
    u.calm.value = Math.max(s.hist, s.wait * 0.85)
    wait.value = s.wait
    ok.value = s.ok
    fail.value = s.fail

    // a whole lap looks like none (the row repeats), so only its fraction moves the cars
    // In the last chapter the lines run by themselves. On the way back they stop at a whole number of places, which looks the
    // same as none.
    pace = close ? pace + (close.speed / 60 - pace) * (1 - Math.exp(-3 * dt)) : 0.75 * s.flow
    run += dt * pace
    if (!close && s.flow < 0.05) run = Math.abs(run - Math.round(run / PITCH) * PITCH) < 1e-3 ? 0 : run + (Math.round(run / PITCH) * PITCH - run) * (1 - Math.exp(-4 * dt))
    line = s.dist + (s.lap - Math.floor(s.lap + 1e-6)) * PITCH + run
    // Until the camera is back at the booth (chapter 7) the line ahead of the story's car is empty: nothing stands between it
    // and the camera, and no car appears or leaves at the line's end while the camera passes it.
    const lead = s.dist < 17 && s.py < 10 ? STORY_CAR + line + 1 : Infinity
    // cars: one every 6 m; with less traffic the row stays around the camera's part of the line
    const from = perLine * PITCH >= LINE_END - LINE_START ? LINE_START : -14
    for (let i = 0; i < perLine; i++) {
      const x = STORY_CAR + line + i * PITCH - from
      carX[i] = from + (((x % span) + span) % span)
    }
    // Only the story's car, and only while it is in the tunnel chapter: it is complete before the camera turns to it, and bare
    // again after the camera has left, so no wheels ever appear in view. All the others are bodies, as in a real paint shop.
    const complete = s.dist > 5.5 && s.dist < 18.4 && s.py < 10
    const out = layers(s.explode)
    const showLines = s.plant > 0.004
    u.veil.value = 1 - s.plant
    // From low down, the front row and the booths further up the line would stand in the way, even unseen in thick haze (on a
    // quick way back from chapter 8 the camera is down before the haze has closed)
    const clear = s.py > 10 || s.plant > 0.1
    inTheWay.visible = clear
    farConveyor.count = clear ? LENGTHS * 2 : LENGTHS
    for (const o of moving) o.count = 0
    for (let li = 0; li < 3; li++) {
      if (li !== 1 && !(showLines && (clear || li === 2))) continue
      for (let i = 0; i < perLine; i++) {
        const x = carX[i] + SHIFT[li]
        const inside = x > LINE_START + 2 && x < LINE_END - 2.6 && !(li === 1 && x > lead)
        const close = li === 1 && Math.abs(x - 1) < NEAR
        if (!inside) continue
        const rack = close ? skids : farSkids
        rack.setMatrixAt(rack.count++, m4.makeTranslation(x, 0, LINES[li]))
        const finished = li === 1 && x > FINISHED
        const body = close || finished ? cars : farCars
        m4.makeTranslation(x, SHELL_Y + (li === 1 ? out[5] * 1.1 : 0), LINES[li])
        if (close) carShadows.setMatrixAt(carShadows.count++, m4)
        body.setMatrixAt(body.count++, m4)
        if (li === 1 && i === 0 && complete) for (const o of finish) o.setMatrixAt(o.count++, m4)
      }
    }
    farConveyor.visible = showLines
    const crewed = s.plant > 0.02 && s.py > 10
    for (const o of [...crewParts, crewFans]) o.visible = crewed
    if (crewed) crewAt((z) => carX.map((x) => x + SHIFT[LINES.indexOf(z)]), phase)
    chain.position.x = line % 0.2 // the links repeat every 0.2 m
    for (const o of moving) o.instanceMatrix.needsUpdate = true
    const near = carX.filter((x) => x < lead).sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))
    const seeThrough = s.xray > 0.002
    for (const v of xrayViews) v.visible = seeThrough
    carLines.forEach((l, i) => l.position.set(near[i], SHELL_Y, 0))
    pastMarks.visible = s.hist > 0.01
    pastMarks.position.set(near[0], SHELL_Y, 0)
    for (const g of ghosts) {
      g.visible = s.hist > 0.01
      g.position.set(near[0], SHELL_Y, g.position.z)
    }

    // robots: always breathing; the guns fire while a body is passing them
    phase += dt * rate
    const k = stroke01(phase)
    const [a2, a3, a4] = armPose(k, shape)
    const body = carX.some((x) => Math.abs(x - GUN_X) < P.body.l / 2)
    u.phase.value = phase
    u.rate.value = rate
    u.stroke.value = k
    u.shafts.value = (1 - s.explode) * (1 - 0.7 * s.xray) * extra.air
    u.spray.value += ((body && s.wait < 0.5 && s.xray < 0.5 ? 1 : 0) - u.spray.value) * Math.min(1, dt * 6)
    const turn = (arm: { joints: Group[] }, angles: number[]) => angles.forEach((a, i) => (arm.joints[i].rotation.x = a))
    uMender.value = smooth((s.mend - 0.34) * 20) * smooth((0.7 - s.mend) * 20)
    mender.fan.visible = uMender.value > 0.01
    turn(mender, armPose(uMender.value > 0.01 ? 0.5 + 0.25 * Math.sin(s.mend * 60) : 0.75, shape))
    for (const arm of arms) {
      turn(arm, [a2, a3, a4])
      arm.fan.visible = u.spray.value > 0.01 || s.equip > 0.01
    }
    carriage.position.z = P.top.lo + k * P.top.stroke

    // layers separate from the top down: ceiling, lights, pipes, robots, walls, and last the bodies lift off the conveyor
    ceiling.position.y = out[0] * 4.6
    lights.position.y = out[1] * 3.4
    pipes.position.set(0, out[2] * 2, out[2] * -0.8)
    machines.position.set(0, out[3] * 1.2, out[3] * 1.6)
    walls.position.z = out[4] * -3
    u.open.value = smooth((s.py - 9) / 6) // from high above you look into every booth
    ceiling.visible = u.open.value < 0.999
    mistCloud.object.visible = u.spray.value > 0.01
    air.visible = s.plant < 0.6 && s.tunnel < 0.6

    barrier.rotation.x = (s.wait - 1) * 0.95 // up unless a person is needed; under the ceiling
    beacon.color.lerpColors(c.wait, c.ok, s.ok / Math.max(s.wait + s.ok, 1e-3)).lerp(c.fail, s.fail)
    beacon.intensity = Math.max(s.wait, s.ok, s.fail) * 26
    uKey.value = 1.3 * s.key * (1 - 0.75 * s.xray)
    uPlant.value = 0.35 * s.plant
    uCar.value = STORY_CAR + line
    hemi.intensity = (0.25 + 0.65 * s.wall * s.key) * (1 - 0.85 * s.xray) + 0.55 * s.day
    magenta.intensity = 7 * s.wall * (1 - 0.6 * s.xray)
    violet.intensity = 3 * s.wall * (1 - 0.6 * s.xray)
    neighbour.intensity = 5 * s.plant

    // the tunnel opens: posts sink, tops rise, and each back tube lies down as a bar
    posts.position.y = smooth(s.chart * 1.6) * -3.3
    tops.position.y = smooth(s.chart * 1.6) * 5
    written = narrow ? 0 : smooth((s.chart - 0.82) / 0.18) // too small to read on a phone; the table there says it
    uLaid.value = smooth((s.chart - 0.35) / 0.4)
    for (const b of bars) {
      const t = smooth((s.chart - 0.1 - b.order * 0.045) / 0.45)
      const len = RAIL * b.share
      b.o.position.set(lerp(b.from, RAIL_X + len / 2, t), lerp(1.6, b.y, t), lerp(-2.05, -1.6, t))
      b.o.rotation.z = (t * Math.PI) / 2
      b.o.scale.set(lerp(0.36, 0.13, t), lerp(2.7, len, t), 1)
      b.o.visible = written < 1
    }
    plant.visible = showLines
    nextCeiling.visible = ceiling.visible
    if (showLines) {
      sorterAt(time)
      gantry.position.x = WINDOWS[2] + 0.35 + Math.sin(time * 0.55) * 0.95
      u.scan.value = gantry.position.x
      uLog.value = s.log
      needle.rotation.z = (Math.PI / 180) * (120 - 240 * (0.58 * s.doubt + Math.sin(time * 5) * 0.004 * s.doubt)) // it stops far under the 0.9
      uLamp.value = smooth((s.doubt - 0.85) / 0.15) * (0.8 + 0.2 * Math.sin(time * 2.2))
    }
    // the tunnel and the bay are there before the camera turns to them
    tunnel.visible = s.tunnel > 0.01 || s.dist > 5.5 || s.py > 10
    rework.visible = s.dist > 11 || s.py > 10
    reworkLight.intensity = rework.visible ? 22 : 0
    // the old booth goes back to white before the new one lights up
    const pointed = others.find((o) => o.id === highlight)
    const at = litAt.value as Vector3
    if (pointed && at.z < 0.02) at.set(pointed.x, pointed.z, at.z)
    const same = pointed && at.x === pointed.x && at.y === pointed.z
    at.z += ((same ? 1 : 0) - at.z) * Math.min(1, dt * (same ? 7 : 14))
    high.value = Math.min(1, Math.max(0, (s.py - 8) / 8)) * (extra.flying ? 0 : 1 - s.signs) // in the control room the labels name the booths
  }

  // where the six layers' names point, in the order of the list on the page (STACK in story.ts), top to bottom
  const tags: [Object3D, Vector3][] = [
    [ceiling, new Vector3(-1, 3.6, 2.4)], [lights, new Vector3(-1, 3.5, 1.05)], [pipes, new Vector3(0, 3.32, -2.4)],
    [machines, new Vector3(1.4, 3.3, 2.3)], [walls, new Vector3(0.4, 3.62, -HALF_W)], [root, new Vector3(0, 0.48, 0.5)],
  ]
  const tagAt = (i: number, out: Vector3) => out.copy(tags[i][0].position).add(tags[i][1])

  /** For the page's sharp copy of the results: how visible it is, a bar's corners, and where the text of a row or a bar starts. */
  const chart = {
    shown: () => written,
    corner: (bar: number, i: number, out: Vector3) => bars[bar].o.localToWorld(out.set(i === 0 || i === 3 ? -0.5 : 0.5, i < 2 ? -0.5 : 0.5, 0.025)),
    label: (row: number, out: Vector3) => out.set(RAIL_X, 4.62 - row * 0.72 + 0.2, -1.6),
    value: (bar: number, out: Vector3) => out.set(RAIL_X + RAIL * bars[bar].share + 0.12, bars[bar].y, -1.6),
  }

  /**
   * Shows everything at once, wherever the camera looks, and returns how to undo it. Drawn once behind the still, this
   * prepares every shader; otherwise the first scroll freezes each time a new part of the plant comes into view.
   */
  const showAll = () => {
    const undo: (() => void)[] = []
    root.traverse((o) => {
      const { visible, frustumCulled } = o
      undo.push(() => Object.assign(o, { visible, frustumCulled }))
      o.visible = true
      o.frustumCulled = false
    })
    return () => undo.forEach((f) => f())
  }

  /** The theme has changed. The shaders follow by themselves (v3 in paint.ts); lamps and drawn pictures hold copies. */
  const retint = () => {
    magenta.color.copy(c.face)
    violet.color.copy(c.glow)
    redraw()
  }

  return {
    root,
    look,
    retint,
    haze: grain,
    pose,
    swap,
    trailMoves,
    tagAt,
    chart,
    showAll,
    reflection,
    dispose() {
      for (const d of disposables) d.dispose()
      for (const o of instanced) o.dispose()
      air.dispose()
    },
  }
}
