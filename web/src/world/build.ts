import {
  abs, cos, float, fract, hash, instanceIndex, max, mix, mx_noise_float, normalWorldGeometry, positionLocal, positionWorld, pow, reflector, sin,
  smoothstep, texture, uniform, uv, vec2, vec3, cameraPosition, reflect,
} from "three/tsl"
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, EdgesGeometry, Euler,
  Group, InstancedMesh, LineBasicNodeMaterial, LineSegments, Matrix4, Mesh, MeshBasicNodeMaterial, MeshSSSNodeMaterial, MeshStandardMaterial, MeshStandardNodeMaterial,
  PlaneGeometry, PointLight, Quaternion, RepeatWrapping, SpotLight, SRGBColorSpace, Vector3, HemisphereLight, type Material, type Object3D,
} from "three/webgpu"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { P, phaseRate, stroke01 } from "../../sims/booth/kin.js"
import { carPaint, CEILING, colors, GUN_X, HALF_W, LINE_Z, pitLight, rimLight, solidMask, stripLight, u, v3, type F, type V3 } from "./paint"
import { causticTexture, caustics, detail, detailTexture, softShadow, toView } from "./surface"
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
const SHELL_Y = P.skidTop - 0.07

export type BuildOptions = { air: number; reflection: number; shadow: number; softShadow: boolean; traffic: number }
export type Models = { shell: BufferGeometry; robot: Group; gun: Group }

/** Every mesh under a node as one plain float geometry (the files are quantised, which merging cannot use). */
function flatten(root: Object3D): BufferGeometry {
  root.updateMatrixWorld(true)
  const parts: BufferGeometry[] = []
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const src = o.geometry as BufferGeometry
    const g = new BufferGeometry()
    for (const name of ["position", "normal"]) {
      const a = src.getAttribute(name)
      const out = new Float32Array(a.count * 3)
      for (let i = 0; i < a.count; i++) out.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3)
      g.setAttribute(name, new BufferAttribute(out, 3))
    }
    g.setIndex(Array.from(src.index!.array))
    parts.push(g.applyMatrix4(o.matrixWorld))
  })
  return mergeGeometries(parts)
}

export async function loadModels(): Promise<Models> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const base = import.meta.env.BASE_URL
  const [shell, robot, gun] = await Promise.all(["ace-shell", "paint-robot", "spray-gun"].map((n) => loader.loadAsync(`${base}sims/${n}.glb`)))
  return { shell: flatten(shell.scene), robot: robot.scene, gun: gun.scene }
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
  const agentGlow = v3(c.agent).mul(edge).mul(5)

  const grain = own(detailTexture("grain"))
  const brushed = own(detailTexture("brushed"))
  const web = own(causticTexture())

  /** A solid surface that the X-ray can dissolve, with a normal, roughness and cavity map laid on by position. */
  const surface = (color: V3 | ReturnType<typeof vec3>, roughness: number, metalness: number, emissive?: unknown, map = metalness > 0.6 ? brushed : grain, relief = 0.03) => {
    const m = own(new MeshStandardNodeMaterial({ metalness }))
    const d = detail(map, metalness > 0.6 ? 2.6 : 0.55, metalness > 0.6 ? 0.025 : relief)
    m.colorNode = (color as V3).mul(d.cavity.mul(0.06).add(0.94))
    m.normalNode = d.normal
    m.roughnessNode = d.rough.sub(0.5).mul(0.16).add(roughness).clamp(0.08, 1)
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
    .mul(sin(positionWorld.x.mul(1.7).sub(u.time.mul(1.6))).mul(0.12).add(0.34))
    .mul(smoothstep(0, 0.04, u.xray))
  const xrayViews: Object3D[] = []
  const edges = (g: BufferGeometry, angle: number, parent: Object3D) => {
    const l = new LineSegments(own(new EdgesGeometry(g, angle)), xrayLine)
    parent.add(l)
    xrayViews.push(l)
    return l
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
  const inBay = smoothstep(1.27, 1.25, abs(laneZ)).mul(smoothstep(X0 - 0.02, X0 + 0.02, positionWorld.x)).mul(smoothstep(X1 + 0.02, X1 - 0.02, positionWorld.x)) as F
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
  const CX = (X0 + X1) / 2

  const seams = own(canvasTexture([256, 256], (x) => {
    x.fillStyle = "#f4f4f4"
    x.fillRect(0, 0, 256, 256)
    x.fillStyle = "#a9adb0"
    x.fillRect(0, 0, 4, 256)
    x.fillRect(0, 0, 256, 3)
    x.fillStyle = "#ffffff"
    x.fillRect(4, 3, 2, 253)
  }, [L / 1.2, 3]))
  const wallMat = surface(texture(seams).rgb.mul(0.72) as unknown as V3, 0.3, 0, stripLight(positionWorld as unknown as V3, reflect(eye.negate(), normalWorldGeometry) as unknown as V3, 0.1).mul(0.07))
  const steelMat = surface(vec3(0.62, 0.63, 0.64), 0.32, 0.15)
  const darkMat = surface(vec3(0.27, 0.275, 0.28), 0.38, 0.1)

  const back = mesh(box(L, 3.6, 0.08, CX, 1.8, -HALF_W - 0.04), wallMat, walls)
  back.receiveShadow = true
  const ends = [X0, X1].flatMap((x) => [box(0.1, 3.6, 1.2, x, 1.8, -1.9), box(0.1, 1.0, 3.2, x, 3.1, 0.3)])
  mesh(mergeGeometries(ends), wallMat, walls)
  // frames that carry the seams' rhythm: columns on the back wall, and the cut near side as a slim frame
  const columns = Array.from({ length: 8 }, (_, i) => box(0.07, 3.5, 0.1, X0 + (i * L) / 7, 1.75, -HALF_W + 0.05))
  mesh(mergeGeometries([...columns, box(L, 0.1, 0.1, CX, 3.55, HALF_W), box(L, 0.08, 0.08, CX, 0.04, HALF_W)]), steelMat, walls)
  edges(box(L, 3.6, 5, CX, 1.8, 0), 1, walls)
  edges(mergeGeometries(columns), 20, walls)

  // light boxes behind glass on the back wall: the signature colours, alternating
  const boxMat = (color: V3 | ReturnType<typeof vec3>) => {
    const m = own(new MeshBasicNodeMaterial())
    const p = uv()
    const vignette = smoothstep(0, 0.18, p.y).mul(smoothstep(1, 0.7, p.y)).mul(0.65).add(0.35) as F
    m.colorNode = color.mul(vignette).mul(u.wall).mul(1.5)
    m.maskNode = solid
    return m
  }
  const panes: [BufferGeometry[], BufferGeometry[]] = [[], []]
  for (let i = 0; i < 7; i++) panes[i % 2].push(new PlaneGeometry(1.34, 0.72).translate(X0 + ((i + 0.5) * L) / 7, 2.15, -HALF_W + 0.012))
  mesh(mergeGeometries(panes[0]), boxMat(mix(vec3(0.95, 0.97, 1), v3(c.flop), 0.12)), lights)
  mesh(mergeGeometries(panes[1]), boxMat(mix(vec3(0.95, 0.97, 1), v3(c.glow), 0.12)), lights)
  const lowStrip = mesh(box(L - 0.6, 0.05, 0.03, CX, 0.42, -HALF_W + 0.02), glow(v3(c.face), u.wall.mul(1.8) as F), lights)
  ;(lowStrip.material as MeshBasicNodeMaterial).maskNode = solid

  // filter ceiling with four light strips
  const filters = own(canvasTexture([256, 256], (x) => {
    x.fillStyle = "#e9e9e9"
    x.fillRect(0, 0, 256, 256)
    x.fillStyle = "#b9bcc0"
    x.fillRect(0, 0, 8, 256)
    x.fillRect(0, 0, 256, 8)
  }, [L / 1.2, 5]))
  // the filter cloth scatters the lamps' light inside itself: a soft glow that dies away from each strip, and more
  // where the cloth is thin
  const laneAt = (z: number) => laneZ.sub(z).abs()
  const fromLamp = laneAt(-1.05).min(laneAt(1.05)).min(laneAt(-2.05).add(0.15)).min(laneAt(2.05).add(0.15)) as F
  const clothGlow = vec3(1, 0.93, 0.85).mul(fromLamp.mul(-2.4).exp()).add(0.35).mul(detail(grain, 1.3, 0).cavity.mul(0.08).add(0.92)).mul(u.key).mul(0.5)
  const ceil = mesh(new PlaneGeometry(L, 5).rotateX(Math.PI / 2).translate(CX, CEILING + 0.1, 0), surface(texture(filters).rgb.mul(0.5) as unknown as V3, 0.9, 0, clothGlow, grain, 0.08), ceiling)
  ceil.receiveShadow = false
  mesh(mergeGeometries([-1.6, 0, 1.6].map((z) => box(L, 0.08, 0.08, CX, CEILING + 0.02, z))), steelMat, ceiling)
  const stripParts: BufferGeometry[] = []
  for (let i = 0; i < 5; i++)
    for (const [z, w] of [[-1.05, 0.22], [1.05, 0.22], [-2.05, 0.1], [2.05, 0.1]] as const) stripParts.push(box(2.2, 0.05, w, (i - 2) * 2.4 + 1.2, CEILING, z))
  const stripMat = glow(vec3(1, 0.985, 0.97), u.key.mul(2.6) as F)
  stripMat.maskNode = solid
  mesh(mergeGeometries(stripParts), stripMat, lights)

  // paint lines along the back wall: what the process specialist looks at
  const pipeMat = (color: V3 | ReturnType<typeof vec3>, phase: number) => {
    const m = own(new MeshStandardNodeMaterial({ roughness: 0.28, metalness: 0.3 }))
    m.colorNode = vec3(0.42, 0.43, 0.44)
    const flow = smoothstep(0.35, 0.5, fract(positionWorld.x.mul(0.45).sub(u.time.mul(0.5)).add(phase))).mul(smoothstep(0.72, 0.5, fract(positionWorld.x.mul(0.45).sub(u.time.mul(0.5)).add(phase))))
    m.emissiveNode = color.mul(flow.mul(2.6).add(0.3)).mul(u.proc)
    return m
  }
  ;[2.86, 3.04, 3.22].forEach((y, i) => {
    const pipe = new CylinderGeometry(0.055, 0.055, 32, 12).rotateZ(Math.PI / 2).translate(-9, y, -HALF_W + 0.16)
    const drops = [-2.2, 1.0, 4.4].map((x) => new CylinderGeometry(0.03, 0.03, y - 1.1, 8).translate(x + i * 0.16, (y + 1.1) / 2, -HALF_W + 0.16))
    mesh(mergeGeometries([pipe, ...drops]), pipeMat(v3(c.agent), i * 0.33), pipes)
  })

  // ------------------------------------------------------------------ conveyors
  const rails = LINES.flatMap((z) => [-0.42, 0.42].map((dz) => box(LINE_END - LINE_START, 0.24, 0.1, (LINE_START + LINE_END) / 2, 0.38, z + dz)))
  const legs = LINES.flatMap((z) => Array.from({ length: 22 }, (_, i) => box(0.08, 0.3, 0.8, LINE_START + 1.5 + i * 3, 0.13, z)))
  const conveyor = mesh(mergeGeometries([...rails, ...legs]), darkMat)
  conveyor.castShadow = conveyor.receiveShadow = true
  const rollerGeo = own(new CylinderGeometry(0.055, 0.055, 0.78, 10).rotateX(Math.PI / 2))
  const rollers = new InstancedMesh(rollerGeo, steelMat, 110)
  const m4 = new Matrix4()
  for (let i = 0; i < 110; i++) rollers.setMatrixAt(i, m4.makeTranslation(LINE_START + 0.4 + i * 0.6, 0.47, 0))
  root.add(rollers)

  // ------------------------------------------------------------------ cars and skids, on all three lines
  const paint = own(carPaint(web))
  const perLine = opt.traffic
  const cars = new InstancedMesh(own(models.shell), paint, perLine * 3)
  cars.castShadow = true
  cars.receiveShadow = true
  cars.frustumCulled = false
  const skidGeo = own(mergeGeometries([...[-0.42, 0.42].map((z) => box(P.body.l + 0.3, 0.08, 0.12, 0, P.skidTop - 0.04, z)), ...[-1.6, 0, 1.6].map((x) => box(0.1, 0.06, 1, x, P.skidTop + 0.01, 0))]))
  const skids = new InstancedMesh(skidGeo, steelMat, perLine * 3)
  skids.frustumCulled = false
  root.add(cars, skids)
  const carLines = [0, 1, 2].map(() => edges(models.shell, 14, root))

  // ghosts: past cars, for the history specialist
  const ghostMat = own(new LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }))
  ghostMat.colorNode = v3(c.agent)
  ghostMat.opacityNode = u.hist.mul(0.16).mul(smoothstep(8, 3, abs(positionWorld.x.sub(1.2))))
  const ghosts = [0, 1, 2, 3].map(() => {
    const g = new LineSegments(carLines[0].geometry, ghostMat)
    root.add(g)
    return g
  })

  // ------------------------------------------------------------------ robots
  const robotMat = (() => {
    let map: MeshStandardMaterial["map"] = null
    models.robot.traverse((o) => {
      if (o instanceof Mesh && !map) map = (o.material as MeshStandardMaterial).map
    })
    // paint robots wear covers: light from behind scatters through them (three's subsurface material), and the
    // coloured walls draw their edges
    const m = own(new MeshSSSNodeMaterial({ metalness: 0.05 }))
    const d = detail(grain, 1.1, 0.12)
    m.colorNode = ((map ? texture(map).rgb.mul(0.72) : vec3(0.5)) as unknown as V3).mul(d.cavity.mul(0.25).add(0.75))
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
  const node = (name: string) => models.robot.getObjectByName(name)!
  const J2 = node("J2").position.clone()
  const v1: [number, number] = [node("J3").position.y, node("J3").position.z]
  const v2: [number, number] = [node("J4").position.y, node("J4").position.z]
  const flange = node("J4").userData.flange as [number, number, number]
  const gunGeo = flatten(models.gun)
  gunGeo.computeBoundingBox()
  const gunL = gunGeo.boundingBox!.max.x
  const gunMat = surface(vec3(0.5, 0.5, 0.53), 0.25, 0.9, v3(c.agent).mul(u.equip).mul(sin(u.time.mul(3)).mul(0.25).add(0.75)).mul(1.6))
  const shape: RobotShape = { J2, v1, v2, flange }
  const pedH = pillarHeight(shape)
  const fanMat = own(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }))
  const fanLen = ROBOT.tipZ - P.body.w / 2 + 0.12
  const spray = uniform(0)
  const fanK = positionLocal.y.negate().div(fanLen).clamp(0, 1) as F
  const mist = mx_noise_float(positionLocal.mul(vec3(30, 9, 30)).add(vec3(0, u.time.mul(7), 0))).mul(0.5).add(0.6) as F
  fanMat.colorNode = mix(v3(c.face), v3(c.agent), u.equip)
  fanMat.opacityNode = float(1).sub(fanK).mul(0.55).add(0.06).mul(mist).mul(spray.max(u.equip.mul(0.9)))
  const arms = [-1, 1].map((s) => {
    const robot = models.robot.clone(true)
    robot.traverse((o) => {
      if (!(o instanceof Mesh)) return
      o.material = robotMat
      o.castShadow = o.receiveShadow = true
    })
    const solidParts: Mesh[] = []
    robot.traverse((o) => {
      if (o instanceof Mesh) solidParts.push(o)
    })
    for (const part of solidParts) edges(part.geometry, 28, part)
    robot.rotation.y = (s * Math.PI) / 2
    const x = GUN_X - s * (J2.z - ROBOT.reach + flange[2])
    const z = s * (ROBOT.tipZ + flange[0] + gunL)
    robot.position.set(x, pedH, z)
    machines.add(robot)
    mesh(box(ROBOT.pillar, pedH, ROBOT.pillar, x, pedH / 2, z), steelMat, machines).castShadow = true
    const joints = ["J2", "J3", "J4"].map((n) => robot.getObjectByName(n)!)
    const gun = new Group()
    gun.position.set(...flange)
    mesh(gunGeo, gunMat, gun)
    edges(gunGeo, 25, gun)
    const fan = mesh(new ConeGeometry(0.17, fanLen, 32, 1, true).translate(0, -fanLen / 2, 0).scale(1, 1, 0.3), fanMat, gun)
    fan.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(-1, 0, 0), new Vector3(0, -1, 0)))
    fan.position.x = gunL
    joints[2].add(gun)
    return { joints, fan }
  })
  // overhead reciprocator
  mesh(box(0.2, 0.2, 4.6, P.top.x, P.top.y + 0.32, 0), steelMat, machines)
  const carriage = new Group()
  mesh(box(0.3, 0.24, 0.32, 0, 0.2, 0), steelMat, carriage)
  const topGun = mesh(gunGeo, gunMat, carriage)
  topGun.rotation.z = -Math.PI / 2
  topGun.position.y = 0.08
  carriage.position.set(P.top.x, P.top.y, 0)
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
  const hood = new PlaneGeometry(1.7, 1.25, 48, 32)
  {
    const p = hood.getAttribute("position")
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const y = p.getY(i)
      p.setXYZ(i, x * (1 - 0.1 * (y / 1.25 + 0.5)), y, 0.16 * (1 - (x / 0.85) ** 2) + 0.05 * Math.exp(-(((Math.abs(x) - 0.34) / 0.07) ** 2)))
    }
    hood.computeVertexNormals()
  }
  const hoodMat = own(carPaint(web))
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
    hoodMat.side = DoubleSide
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
  const q = new Quaternion().setFromEuler(new Euler())
  const one = new Vector3(1, 1, 1)
  const zero = new Vector3(0, 0, 0)
  const pos = new Vector3()
  const span = perLine * PITCH
  let phase = 0.2
  let lit: string | null = null

  const pose = (s: State, dt: number, time: number, highlight: string | null) => {
    u.time.value = time
    u.key.value = s.key
    u.wall.value = s.wall
    u.tunnel.value = s.tunnel
    u.xray.value = s.xray
    u.day.value = s.day
    u.peel.value = s.peel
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
    let n = 0
    for (let li = 0; li < 3; li++) {
      if (li !== 1 && !showLines) continue
      for (let i = 0; i < perLine; i++) {
        const x = carX[i] + (li === 1 ? 0 : li === 0 ? 2.2 : -1.6)
        // the place ahead of the story's car stays empty, so nothing stands between it and the camera
        const inside = x > LINE_START + 2 && x < LINE_END - 2.6 && !(li === 1 && i === 1)
        cars.setMatrixAt(n, m4.compose(pos.set(x, SHELL_Y, LINES[li]), q, inside ? one : zero))
        skids.setMatrixAt(n, m4.compose(pos.set(x, 0, LINES[li]), q, inside ? one : zero))
        n++
      }
    }
    cars.count = skids.count = n
    cars.instanceMatrix.needsUpdate = skids.instanceMatrix.needsUpdate = true
    const near = [...carX].sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))
    carLines.forEach((l, i) => l.position.set(near[i], SHELL_Y, 0))
    const seeThrough = s.xray > 0.002
    for (const v of xrayViews) v.visible = seeThrough
    ghosts.forEach((g, i) => {
      g.visible = s.hist > 0.01
      g.position.set((((time * 1.5 + i * 4) % 16) + 16) % 16 - 7, SHELL_Y + 0.02, -0.9 + (i % 2) * 1.8)
    })

    // robots: always breathing; the guns fire while a body is passing them
    phase += dt * phaseRate(P.nominal) * 0.55
    const k = stroke01(phase)
    const [a2, a3, a4] = armPose(k, shape)
    const body = carX.some((x) => Math.abs(x - GUN_X) < P.body.l / 2)
    spray.value += ((body && s.wait < 0.5 && s.xray < 0.5 ? 1 : 0) - spray.value) * Math.min(1, dt * 6)
    for (const arm of arms) {
      arm.joints[0].rotation.x = a2
      arm.joints[1].rotation.x = a3
      arm.joints[2].rotation.x = a4
      arm.fan.visible = spray.value > 0.01 || s.equip > 0.01
    }
    carriage.position.z = P.top.lo + k * P.top.stroke

    // layers separate
    const e = s.explode
    ceiling.position.y = e * 3.4
    lights.position.set(0, e * 1.9, e * -0.2)
    pipes.position.set(0, e * 1.2, e * -2.4)
    walls.position.set(0, 0, e * -1.5)
    machines.position.set(e * -0.5, e * 0.5, 0)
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
    if (highlight !== lit) lit = highlight
    others.forEach((o, i) => (boothLit[i].value += ((o.id === lit ? 1 : 0) - boothLit[i].value) * Math.min(1, dt * 7)))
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
    pose,
    showAll,
    dispose() {
      for (const d of disposables) d.dispose()
      cars.dispose()
      skids.dispose()
      rollers.dispose()
      air.dispose()
    },
  }
}
