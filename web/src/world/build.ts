import {
  abs, cos, float, fract, hash, instanceIndex, max, mix, mx_noise_float, normalWorldGeometry, positionLocal, positionWorld, pow, reflector, sin,
  smoothstep, step, texture, uniform, vec2, vec3, cameraPosition, reflect, floor, vertexColor,
} from "three/tsl"
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, EdgesGeometry,
  Group, InstancedMesh, LineBasicNodeMaterial, LineSegments, Matrix4, Mesh, MeshBasicNodeMaterial, MeshSSSNodeMaterial, MeshStandardNodeMaterial,
  PlaneGeometry, PointLight, RepeatWrapping, SpotLight, SRGBColorSpace, Vector3, HemisphereLight, type Material, type Node, type Object3D,
} from "three/webgpu"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { P, phaseRate, stroke01 } from "../../sims/booth/kin.js"
import { BAY, carPaint, CEILING, colors, GUN_X, HALF_W, LINE_Z, pitLight, rimLight, solidMask, stripLight, u, v3, type F, type V3 } from "./paint"
import { causticTexture, caustics, detail, detailTexture, fresnel, skinTexture, softShadow, toView } from "./surface"
import { buildMist, pointCloud } from "./air"
import { armPose, pillarHeight, ROBOT, type RobotShape } from "./robot"
import type { State } from "./stations"

// Builds the plant once: the clearcoat booth of the middle line in detail, its two neighbours and the other six booths
// simply, the inspection tunnel and the rework bay. pose() moves it to a state; nothing here reads the page.

const X0 = -5
const X1 = 7
const BOOTH_X = [-31, -15, 1] // primer, base, clearcoat
const LINES = [LINE_Z, 0, -LINE_Z] // PAINT-LINE-01 is nearest the high camera
const LINE_START = -40
const LINE_END = 26
const PITCH = P.pitch
const STORY_CAR = 2.8
const FINISHED = 10.3 // where the inspection tunnel begins
const SHELL_Y = P.skidTop - 0.07
const RATE = phaseRate(P.nominal) * 0.55 // the guns' strokes per second, calmer than the real ones

export type BuildOptions = { air: number; reflection: number; shadow: number; softShadow: boolean; traffic: number; mist: number; points: number }
type Solids = Map<string, BufferGeometry>
type Level = "high" | "medium" | "low"
export type Models = { car: Group; carFar: Group; booth: Group; boothFar: Group; robot: Group; robotFar: Group; level: Level }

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

export async function loadModels(level: Level): Promise<Models> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const base = import.meta.env.BASE_URL
  const load = async (path: string) => {
    const { scene } = await loader.loadAsync(`${base}${path}.glb`)
    scene.updateMatrixWorld(true)
    return scene
  }
  // the simplest level is always there: for the lines far away and for the X-ray's lines
  const NAMES = ["booth", "robot", "car"]
  const far = NAMES.map((n) => load(`models/world/${n}-low`))
  const own = level === "low" ? far : NAMES.map((n) => load(`models/world/${n}-${level}`))
  const [booth, robot, car, boothFar, robotFar, carFar] = await Promise.all([...own, ...far])
  return { booth, robot, car, boothFar, robotFar, carFar, level }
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

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z)

export function buildWorld(models: Models, opt: BuildOptions) {
  const c = colors()
  const root = new Group()
  const disposables: { dispose(): void }[] = []
  const own = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x)
  const { solid, edge } = solidMask()
  const agentGlow = v3(c.agent).mul(edge).mul(2.6)

  const grain = own(detailTexture("grain"))
  const brushed = own(detailTexture("brushed"))
  const web = own(causticTexture())
  const wetSkin = own(skinTexture())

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
  const xrayLine = own(new LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }))
  xrayLine.colorNode = v3(c.agent)
  // lines appear just behind the dissolving edge, and shimmer slowly along the booth
  const front = mix(float(-9), float(15), u.xray)
  xrayLine.opacityNode = smoothstep(0.1, -0.7, positionWorld.x.sub(front))
    .mul(sin(positionWorld.x.mul(1.7).sub(u.time.mul(1.6))).mul(0.09).add(0.24))
    .mul(smoothstep(0, 0.04, u.xray))
  const xrayViews: Object3D[] = []
  const edges = (g: BufferGeometry, angle: number, parent: Object3D) => {
    const l = new LineSegments(own(new EdgesGeometry(g, angle)), xrayLine)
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
  const inBooth = smoothstep(2.5, 2.46, abs(laneZ)).mul(smoothstep(X0 - 0.02, X0 + 0.02, positionWorld.x)).mul(smoothstep(X1 + 0.02, X1 - 0.02, positionWorld.x)).mul(smoothstep(12.5, 12, abs(positionWorld.z))) as F
  const inBay = smoothstep(12.5, 12, abs(positionWorld.z)).mul(smoothstep(1.27, 1.25, abs(laneZ))).mul(smoothstep(X0 - 0.02, X0 + 0.02, positionWorld.x)).mul(smoothstep(X1 + 0.02, X1 - 0.02, positionWorld.x)) as F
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
  if (opt.reflection > 0) {
    const mirror = reflector({ resolutionScale: opt.reflection, bounces: false, generateMipmaps: true })
    mirror.target.rotateX(-Math.PI / 2)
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
  const glassMat = own(new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, metalness: 0, roughness: 0.06 }))
  glassMat.colorNode = vec3(0.7, 0.78, 0.8)
  glassMat.emissiveNode = mirrored.mul(0.3)
  glassMat.opacityNode = fresnel(normalWorldGeometry as unknown as V3, 3).mul(0.5).add(0.1)
  glassMat.maskNode = solid
  const pitWater = surface(vec3(0.03, 0.1, 0.11), 0.08, 0, mix(vec3(1, 0.985, 0.97), v3(c.glow), 0.4).mul(caustics(web, positionWorld.xz as never, 0.6)).mul(u.key).mul(0.5))
  // paint lines: what the process specialist looks at. Paint runs through them in pulses, each line in its own time
  const lineNo = positionWorld.y.sub(2.86).div(0.12).round().clamp(0, 2)
  const beat = fract(positionWorld.x.mul(0.45).sub(u.time.mul(0.5)).add(lineNo.mul(0.33)))
  const flow = smoothstep(0.35, 0.5, beat).mul(smoothstep(0.72, 0.5, beat))
  const pipeMat = modelled(0.12, v3(c.agent).mul(flow.mul(2.6).add(0.3)).mul(u.proc) as unknown as V3)

  const build = (into: Group, names: string[], solidParts: Material = solidMat, lamp: Material = wallTube, outlined = names, cloud = 0) => {
    const mats: Record<string, Material> = { Solid: solidParts, Lamp: lamp, LampBox: trayMat, Strip: lowStrip, FilterCloth: cloth, Glass: glassMat, Water: pitWater }
    for (const [name, g] of gather(names.map((n) => node(n)))) mesh(g, mats[name], into).receiveShadow = name === "Solid" || name === "Water"
    for (const [name, g] of gather(outlined.map((n) => node(n, true)))) {
      edges(g, 35, into)
      if (name === "Solid" && cloud) points(g, cloud, into)
    }
  }
  build(walls, ["Walls", "WallSteel", "WallGlass", "Signs"], solidMat, wallTube, undefined, 1)
  build(ceiling, ["CeilingFrame", "FilterCushions"], solidMat, wallTube, undefined, 0.5)
  build(lights, ["CeilingLamps", "LowStrip"], solidMat, ceilingLamp)
  build(pipes, ["Pipes"], pipeMat, wallTube, undefined, 0.4)
  build(pipes, ["CableTray"])
  // the floor and what is under it stay solid in the X-ray
  const pitMat = modelled(0.07)
  pitMat.maskNode = pitWater.maskNode = null
  pitMat.emissiveNode = mirrored.mul(0.07)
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
  starts.forEach((x, i) => [-1, 1].forEach((side, k) => farConveyor.setMatrixAt(i * 2 + k, m4.makeTranslation(x, 0, side * LINE_Z))))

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
  // past the booth a car is finished: glass, lamps, wheels and cabin join the painted body
  const carGlass = own(new MeshStandardNodeMaterial({ transparent: true, metalness: 0, roughness: 0.05 }))
  carGlass.colorNode = vec3(0.02, 0.025, 0.028)
  carGlass.emissiveNode = stripLight(positionWorld as unknown as V3, reflect(eye.negate(), normalWorldGeometry) as unknown as V3, 0.02).mul(0.3)
  carGlass.opacityNode = fresnel(normalWorldGeometry as unknown as V3, 3).mul(0.3).add(0.66)
  const carMats: Record<string, Material> = { Solid: solidMat, Paint: paint, Glass: carGlass, Lamp: glow(vec3(1, 0.98, 0.95), 1.6), Tail: glow(vec3(0.75, 0.02, 0.015), 1.2) }
  const finish = [...gather([carPart("Trim"), carPart("Panes")])].map(([name, g]) => repeat(g, carMats[name], 4))
  const moving = [cars, farCars, carShadows, skids, farSkids, ...finish]
  const carEdges = own(new EdgesGeometry(gather([carPart("Lines", true)]).get("Paint")!, 32))
  const carShape = gather([carPart("BodyFar", true)]).get("Paint")!
  const carLines = [0, 1, 2].map(() => {
    const l = new LineSegments(carEdges, xrayLine)
    root.add(l)
    xrayViews.push(l)
    points(carShape, 1, l)
    return l
  })

  // ghosts: past cars, for the history specialist
  const ghostMat = own(new LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }))
  ghostMat.colorNode = v3(c.agent)
  ghostMat.opacityNode = u.hist.mul(0.16).mul(smoothstep(8, 3, abs(positionWorld.x.sub(1.2))))
  const ghosts = [0, 1, 2, 3].map(() => {
    const g = new LineSegments(carEdges, ghostMat)
    root.add(g)
    return g
  })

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
  const arms = [-1, 1].map((s) => {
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
    robot.rotation.y = (s * Math.PI) / 2
    const x = GUN_X - s * (J2.z - ROBOT.reach + flange[2])
    const z = s * (ROBOT.tipZ + flange[0] + gunL)
    robot.position.set(x, pedH, z)
    machines.add(robot)
    bodies.forEach((b, i) => {
      const on = b.joint ? joints[Number(b.joint[1]) - 2] : robot
      const o = mesh(b.solid, robotMat, on)
      const l = edges(b.lines, 32, on)
      const shade = mesh(b.lines, unseen, on)
      const dots = points(b.lines, 0.12, on)
      o.receiveShadow = shade.castShadow = true
      if (i === 4) o.position.y = l.position.y = dots.position.y = shade.position.y = -pedH // the pillar stands on the floor
    })
    const gun = new Group()
    gun.position.set(...flange)
    mesh(gunGeo, gunMat, gun)
    edges(gunLines, 32, gun)
    const fan = mesh(new ConeGeometry(0.17, fanLen, 32, 1, true).translate(0, -fanLen / 2, 0).scale(1, 1, 0.3), fanMat, gun)
    fan.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(-1, 0, 0), new Vector3(0, -1, 0)))
    fan.position.x = gunL
    joints[2].add(gun)
    return { joints, fan }
  })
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
  const signal = v3(c.wait).mul(wait).add(v3(c.ok).mul(ok))
  const gate = new Group()
  gate.position.set(5.75, 0, 0)
  root.add(gate)
  mesh(box(0.14, 1.25, 0.14, 0, 0.62, -1.35), steelMat, gate)
  const barrier = mesh(box(0.07, 0.1, 2.7, 0, 0, 1.35), glow(signal.add(vec3(0.03)), 1.9), gate)
  barrier.position.set(0, 1.12, -1.35)
  mesh(new CylinderGeometry(0.03, 0.03, 1.6, 10).translate(0, 2.05, -1.35), steelMat, gate)
  mesh(new CylinderGeometry(0.12, 0.12, 0.3, 24).translate(0, 2.95, -1.35), glow(signal.add(vec3(0.02)), 3.4), gate)
  const beacon = new PointLight(c.wait, 0, 14, 1.6)
  beacon.position.set(6, 2.7, -0.6)
  root.add(beacon)

  // ------------------------------------------------------------------ inspection tunnel
  const tunnel = new Group()
  root.add(tunnel)
  const archGeo: BufferGeometry[] = []
  const archFrame: BufferGeometry[] = []
  for (let x = 10.5; x < 22.3; x += 1.5) {
    archGeo.push(box(0.36, 0.05, 3.7, x, 3.05, 0), box(0.36, 2.7, 0.05, x, 1.6, -2.05), box(0.36, 2.7, 0.05, x, 1.6, 2.05))
    archFrame.push(box(0.5, 0.1, 4.3, x, 3.14, 0), box(0.5, 3.1, 0.1, x, 1.55, -2.14), box(0.5, 3.1, 0.1, x, 1.55, 2.14))
  }
  mesh(mergeGeometries(archGeo), glow(vec3(1, 0.985, 0.97), u.tunnel.mul(0.92).add(0.02) as F), tunnel)
  mesh(mergeGeometries(archFrame), darkMat, tunnel)

  // ------------------------------------------------------------------ rework bay: a hood, sanded and half resprayed
  const rework = new Group()
  rework.position.set(34, 0, 0)
  root.add(rework)
  const hood = gather([carPart("Hood")]).get("Paint")!
  const hoodMat = own(carPaint(web, wetSkin))
  {
    const wetColor = hoodMat.colorNode as V3
    const wetGlow = hoodMat.emissiveNode as V3
    const d = positionLocal.xy.sub(vec2(0.18, -0.05)).length().add(mx_noise_float(positionLocal.mul(5)).mul(0.09)) as F
    const sanded = smoothstep(0.46, 0.43, d) as F
    const metal = smoothstep(0.27, 0.24, d) as F
    // the respray creeps in from the left and starts again
    const cover = smoothstep(0.03, -0.03, positionLocal.x.sub(fract(u.time.mul(0.045)).mul(1.5).sub(0.55))) as F
    const bare = sanded.mul(cover.oneMinus()) as F
    hoodMat.colorNode = mix(wetColor, mix(vec3(0.38, 0.38, 0.39), vec3(0.2, 0.205, 0.215), metal), bare)
    hoodMat.emissiveNode = wetGlow.mul(bare.oneMinus())
    hoodMat.clearcoatNode = bare.oneMinus()
    hoodMat.roughnessNode = mix(float(0.34), float(0.85), bare)
  }
  const panel = mesh(hood, hoodMat, rework)
  panel.position.set(0, 1.35, 0)
  panel.rotation.set(-0.5, 0.42, 0, "YXZ")
  panel.castShadow = true
  mesh(mergeGeometries([box(0.05, 1.2, 0.05, -0.55, 0.6, -0.12), box(0.05, 1.2, 0.05, 0.55, 0.6, -0.12), box(1.3, 0.05, 0.7, 0, 0.05, -0.1), box(1.2, 0.05, 0.05, 0, 1.05, -0.14)]), steelMat, rework)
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
  // The booth behind the main one is seen from the aisle in chapter 4: its near wall has four windows.
  const shellFor = (windows: boolean) => {
    const parts = [box(L, 3.6, 0.1, 0, 1.8, -HALF_W), ...[-1, 1].flatMap((s) => [box(0.1, 3.6, 1.2, (s * L) / 2, 1.8, -1.9), box(0.1, 3.6, 1.2, (s * L) / 2, 1.8, 1.9), box(0.1, 1.3, 2.6, (s * L) / 2, 2.95, 0)])]
    if (windows) {
      parts.push(box(L, 0.7, 0.1, 0, 0.35, HALF_W), box(L, 1.15, 0.1, 0, 3.03, HALF_W))
      for (let i = 0; i <= 4; i++) parts.push(box(i % 4 ? 0.5 : 0.25, 1.8, 0.1, -L / 2 + (i * L) / 4, 1.55, HALF_W))
    } else parts.push(box(L, 0.9, 0.1, 0, 0.45, HALF_W))
    return mergeGeometries(parts)
  }
  const lampFor = () => mergeGeometries([-1.05, 1.05].map((z) => box(L - 0.8, 0.06, 0.2, 0, CEILING, z)))
  const plantWall = surface(vec3(0.56, 0.57, 0.58), 0.35, 0)
  const boothLit = others.map(() => uniform(0))
  others.forEach((s, i) => {
    const g = new Group()
    g.position.set(s.x, 0, s.z)
    const seen = s.z < 0 && s.x === 1
    mesh(shellFor(seen), plantWall, g)
    mesh(lampFor(), glow(mix(vec3(1, 0.985, 0.97), v3(c.face), boothLit[i]), boothLit[i].mul(1.4).add(1.5) as F), g)
    mesh(box(L - 1, 0.3, 0.03, 0, 2.15, -HALF_W + 0.07), glow(mix(v3(c.flop), v3(c.face), boothLit[i]), 1.5), g)
    plant.add(g)
  })
  const high = uniform(0) // the names read from above only
  // booth names over the conveyor after each booth, read from the line's end
  spots.forEach((s) => {
    const label = own(canvasTexture([512, 96], (x) => {
      x.fillStyle = "#fff"
      x.font = "600 64px 'Geist Variable', sans-serif"
      x.textBaseline = "middle"
      x.fillText(s.id, 4, 50)
    }))
    const m = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false }))
    m.colorNode = mix(v3(c.light), v3(c.ground), u.day)
    m.opacityNode = texture(label).a.mul(0.8).mul(high)
    const p = mesh(new PlaneGeometry(6.4, 1.2).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), m, plant)
    p.position.set(s.x + L / 2 + 1.3, 0.75, s.z - 0.6)
  })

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
  let marked: string | null = null

  const pose = (s: State, dt: number, time: number, highlight: string | null) => {
    u.time.value = time
    u.key.value = s.key
    u.wall.value = s.wall
    u.tunnel.value = s.tunnel
    u.xray.value = s.xray
    u.day.value = s.day
    u.peel.value = s.peel
    u.crater.value = s.crater
    u.dust.value = s.dust
    u.run.value = s.run
    u.shade.value = s.shade
    u.env.value = s.env
    u.equip.value = s.equip
    u.proc.value = s.proc
    u.hist.value = s.hist
    wait.value = s.wait
    ok.value = s.ok

    // cars: one every 6 m; with less traffic the row stays around the camera's part of the line
    const from = perLine * PITCH >= LINE_END - LINE_START ? LINE_START : -14
    for (let i = 0; i < perLine; i++) {
      const x = STORY_CAR + s.dist + i * PITCH - from
      carX[i] = from + (((x % span) + span) % span)
    }
    const showLines = s.plant > 0.02
    for (const o of moving) o.count = 0
    for (let li = 0; li < 3; li++) {
      if (li !== 1 && !showLines) continue
      for (let i = 0; i < perLine; i++) {
        const x = carX[i] + (li === 1 ? 0 : li === 0 ? 2.2 : -1.6)
        // the place ahead of the story's car stays empty, so nothing stands between it and the camera
        const inside = x > LINE_START + 2 && x < LINE_END - 2.6 && !(li === 1 && i === 1)
        const close = li === 1 && Math.abs(x - 1) < NEAR
        if (!inside) continue
        const rack = close ? skids : farSkids
        rack.setMatrixAt(rack.count++, m4.makeTranslation(x, 0, LINES[li]))
        const finished = li === 1 && x > FINISHED
        const body = close || finished ? cars : farCars
        m4.makeTranslation(x, SHELL_Y, LINES[li])
        if (close) carShadows.setMatrixAt(carShadows.count++, m4)
        body.setMatrixAt(body.count++, m4)
        if (finished) for (const o of finish) o.setMatrixAt(o.count++, m4)
      }
    }
    farConveyor.visible = showLines
    chain.position.x = s.dist % 0.2 // the links repeat every 0.2 m
    for (const o of moving) o.instanceMatrix.needsUpdate = true
    const near = [...carX].sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))
    carLines.forEach((l, i) => l.position.set(near[i], SHELL_Y, 0))
    const seeThrough = s.xray > 0.002
    for (const v of xrayViews) v.visible = seeThrough
    ghosts.forEach((g, i) => {
      g.visible = s.hist > 0.01
      g.position.set((((time * 1.5 + i * 4) % 16) + 16) % 16 - 7, SHELL_Y + 0.02, -0.9 + (i % 2) * 1.8)
    })

    // robots: always breathing; the guns fire while a body is passing them
    phase += dt * RATE
    const k = stroke01(phase)
    const [a2, a3, a4] = armPose(k, shape)
    const body = carX.some((x) => Math.abs(x - GUN_X) < P.body.l / 2)
    u.phase.value = phase
    u.rate.value = RATE
    u.stroke.value = k
    u.shafts.value = (1 - s.explode) * (1 - 0.7 * s.xray)
    u.spray.value += ((body && s.wait < 0.5 && s.xray < 0.5 ? 1 : 0) - u.spray.value) * Math.min(1, dt * 6)
    for (const arm of arms) {
      arm.joints[0].rotation.x = a2
      arm.joints[1].rotation.x = a3
      arm.joints[2].rotation.x = a4
      arm.fan.visible = u.spray.value > 0.01 || s.equip > 0.01
    }
    carriage.position.z = P.top.lo + k * P.top.stroke

    // layers separate
    const e = s.explode
    ceiling.position.y = e * 3.4
    lights.position.set(0, e * 1.9, e * -0.2)
    pipes.position.set(0, e * 1.2, e * -2.4)
    walls.position.set(0, 0, e * -1.5)
    machines.position.set(e * -0.5, e * 0.5, 0)
    ceiling.visible = s.py < 14 // from high above you look into every booth
    mistCloud.object.visible = u.spray.value > 0.01
    air.visible = s.plant < 0.6 && s.tunnel < 0.6

    barrier.rotation.x = (s.wait - 1) * 1.25 // up unless a person is needed
    beacon.color.copy(s.wait >= s.ok ? c.wait : c.ok)
    beacon.intensity = Math.max(s.wait, s.ok) * 26
    uKey.value = 1.3 * s.key * (1 - 0.75 * s.xray)
    uPlant.value = 0.35 * s.plant
    uCar.value = STORY_CAR + s.dist
    hemi.intensity = (0.25 + 0.65 * s.wall * s.key) * (1 - 0.85 * s.xray) + 0.55 * s.day
    magenta.intensity = 7 * s.wall * (1 - 0.6 * s.xray)
    violet.intensity = 3 * s.wall * (1 - 0.6 * s.xray)
    neighbour.intensity = 16 * s.plant

    plant.visible = showLines
    tunnel.visible = s.tunnel > 0.01
    rework.visible = s.dist > 11 && s.explode < 0.9
    reworkLight.intensity = rework.visible ? 22 : 0
    if (highlight !== marked) marked = highlight
    others.forEach((o, i) => (boothLit[i].value += ((o.id === marked ? 1 : 0) - boothLit[i].value) * Math.min(1, dt * 7)))
    high.value = Math.min(1, Math.max(0, (s.py - 8) / 8))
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

  return {
    root,
    haze: grain,
    pose,
    showAll,
    dispose() {
      for (const d of disposables) d.dispose()
      for (const o of instanced) o.dispose()
      air.dispose()
    },
  }
}
