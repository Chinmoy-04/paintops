// Turns the four Sketchfab downloads (web/models-src/, git-ignored) into the optimised .glb files the web app serves.
//   node scripts/models/prepare.mjs
// Step 1 (this file, @gltf-transform/core): keep only the parts we use, bake their transforms, put each model in real
// metres with a known origin and facing, and (robot) rebuild a joint hierarchy so it can be posed.
// Step 2 (@gltf-transform/cli `optimize`): weld, simplify where asked, resize textures to 512 px WebP, quantise and
// meshopt-compress. Joins, flattening, instancing and palettes are off so named parts and joints survive.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, NodeIO } from '@gltf-transform/core'

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// sharp (image processing) is the CLI's own dependency, used by its WebP step; borrowed here to edit one texture
const sharp = createRequire(createRequire(import.meta.url).resolve('@gltf-transform/cli'))('sharp')
const SRC = path.join(WEB, 'models-src')
const TMP = path.join(SRC, '_build')
fs.mkdirSync(TMP, { recursive: true })
const io = new NodeIO()

// ---- 4x4 column-major matrices (glTF's layout)
const mul = (a, b) => {
  const o = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  return o
}
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
const S = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]
const RY = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]
const RX = (a) => [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]
const apply = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r])
/** Inverse-transpose of the upper 3x3, for normals under non-uniform scale. */
function normalMatrix(m) {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]] // rows
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  // inverse transpose = cofactor matrix / det, as a row-major 3x3
  return [A, B, C, -(b * i - c * h), a * i - c * g, -(a * h - b * g), b * f - c * e, -(a * f - c * d), a * e - b * d].map((v) => v / det)
}

/** Every primitive under a node (its own mesh and its descendants'), with its world matrix. */
function primsUnder(node) {
  const out = []
  const walk = (n) => {
    const mesh = n.getMesh()
    if (mesh) for (const p of mesh.listPrimitives()) out.push({ prim: p, world: n.getWorldMatrix(), node: n })
    n.listChildren().forEach(walk)
  }
  walk(node)
  return out
}

function bounds(items, pre = T(0, 0, 0)) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const { prim, world } of items) {
    const m = mul(pre, world), a = prim.getAttribute('POSITION'), v = []
    for (let i = 0; i < a.getCount(); i++) {
      const w = apply(m, a.getElement(i, v))
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]) }
    }
  }
  return { lo, hi }
}

/** Copies a primitive into `out` with matrix m baked into positions and normals. UVs only when keepUV. */
function copyPrim(out, buffer, prim, m, material, keepUV = false) {
  const pos = prim.getAttribute('POSITION')
  const nor = prim.getAttribute('NORMAL')
  const uv = prim.getAttribute('TEXCOORD_0')
  const nm = normalMatrix(m)
  const n = pos.getCount()
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3)
  const v = []
  for (let i = 0; i < n; i++) {
    P.set(apply(m, pos.getElement(i, v)), i * 3)
    if (nor) {
      const [x, y, z] = nor.getElement(i, v)
      const w = [nm[0] * x + nm[1] * y + nm[2] * z, nm[3] * x + nm[4] * y + nm[5] * z, nm[6] * x + nm[7] * y + nm[8] * z]
      const len = Math.hypot(...w) || 1
      N.set(w.map((c) => c / len), i * 3)
    }
  }
  const p = out.createPrimitive().setMaterial(material)
    .setAttribute('POSITION', out.createAccessor().setType('VEC3').setArray(P).setBuffer(buffer))
  if (nor) p.setAttribute('NORMAL', out.createAccessor().setType('VEC3').setArray(N).setBuffer(buffer))
  if (keepUV && uv) p.setAttribute('TEXCOORD_0', out.createAccessor().setType('VEC2').setArray(new Float32Array(uv.getArray())).setBuffer(buffer))
  // a mirroring matrix flips winding; none of ours mirror, but check rather than assume
  const flip = nm[0] * (nm[4] * nm[8] - nm[5] * nm[7]) - nm[1] * (nm[3] * nm[8] - nm[5] * nm[6]) + nm[2] * (nm[3] * nm[7] - nm[4] * nm[6]) < 0
  if (flip) throw new Error('mirroring transform: winding would need flipping')
  const idx = prim.getIndices()
  if (idx) p.setIndices(out.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx.getArray())).setBuffer(buffer))
  return p
}

function newDoc() {
  const out = new Document()
  const buffer = out.createBuffer()
  const scene = out.createScene('Scene')
  out.getRoot().setDefaultScene(scene)
  return { out, buffer, scene }
}

const byName = (doc, name) => {
  const n = doc.getRoot().listNodes().find((x) => x.getName() === name)
  if (!n) throw new Error(`no node ${name}`)
  return n
}

// ---------------------------------------------------------------- Ace '11: the booth's car shell
// Painted panels only (body, hood, bumpers): no glass, interior, wheels, lights, plates, badges or underbody, as a body
// in a paint shop has none of those. Scaled to kin.js's body (4.6 x 1.42 x 1.8 m), front toward +x, centred on x and
// z, ground (the model's y = 0) at y = 0. The length stretch (x1.2) is the price of keeping kin.js's readouts.
async function ace() {
  const src = await io.read(path.join(SRC, 'ace_11_-_low_poly_model/scene.gltf'))
  const parts = ['Ace11_Body', 'Ace11_Hood', 'Ace11_Bumper_Front', 'Ace11_Bumper_Rear'].flatMap((n) => primsUnder(byName(src, n)))
  const { lo, hi } = bounds(parts)
  const BODY = { l: 4.6, w: 1.8, h: 1.42 } // kin.js P.body
  const m = mul(S(BODY.l / (hi[0] - lo[0]), BODY.h / hi[1], BODY.w / (hi[2] - lo[2])), T(-(lo[0] + hi[0]) / 2, 0, -(lo[2] + hi[2]) / 2))
  const { out, buffer, scene } = newDoc()
  const paint = out.createMaterial('Paint').setBaseColorFactor([0.6, 0.65, 0.7, 1]).setRoughnessFactor(0.5)
  const mesh = out.createMesh('Shell')
  for (const { prim, world } of parts) mesh.addPrimitive(copyPrim(out, buffer, prim, mul(m, world), paint))
  scene.addChild(out.createNode('Shell').setMesh(mesh))
  return { out, name: 'ace-shell', report: `source shell ${(hi[0] - lo[0]).toFixed(3)} x ${hi[1].toFixed(3)} x ${(hi[2] - lo[2]).toFixed(3)} m (l x h x w)` }
}

// ---------------------------------------------------------------- Robotic Manipulator: a posable paint robot
// The download is 17 sibling meshes with their vertices already in place (no hierarchy, no pivots). The three pitch
// joints were found by fitting circles to the joint housings (axes along x): see the lesson. The stand (a 1.2 m round
// table, too wide for the booth) and the gripper are dropped; the gun goes on the flange instead.
// Result: Robot > Base, J2 > Link1, J3 > Link2, J4 > Wrist. Rotating J2, J3, J4 about x poses the arm. Origin: the
// base's foot on its axis. The tool points along +x. J4's extras.flange is where the gun mounts (J4 frame).
const ROBOT = {
  foot: 1.2, // source y of the base's foot (top of the stand)
  j2: [0, 1.51, -0.017],
  j3: [0, 1.788, -0.395],
  j4: [0, 2.066, -0.017],
  flange: [0.766, 1.9255, 0.153], // end of the wrist adapter, on the tool axis
}
async function robot() {
  const src = await io.read(path.join(SRC, 'robotic_manipulator_low_poly/scene.gltf'))
  const part = (n) => primsUnder(byName(src, `Robotic_hand.${n}_low`))
  const { out, buffer, scene } = newDoc()
  // one material: base colour and metal/rough maps kept (resized later); the 8 MB normal map dropped
  const srcMat = src.getRoot().listMaterials().find((x) => x.getName() === 'Robot_hand')
  const tex = (t, image = t.getImage()) => out.createTexture(t.getName()).setImage(image).setMimeType(t.getMimeType()).setURI(t.getURI())
  // the forearm's printed model name ("KR ...") reads like a real maker's product line: paint it out with the panel white
  const base = srcMat.getBaseColorTexture()
  const size = (await sharp(base.getImage()).metadata()).width
  const k = size / 1024
  const patch = (x0, x1) => ({
    input: { create: { width: Math.round((x1 - x0) * k), height: Math.round(150 * k), channels: 3, background: { r: 241, g: 241, b: 241 } } },
    left: Math.round(x0 * k), top: Math.round(718 * k),
  })
  const cleaned = await sharp(base.getImage()).composite([patch(0, 11), patch(184, 195.5)]).jpeg({ quality: 90 }).toBuffer()
  const mat = out.createMaterial('Robot')
    .setBaseColorFactor(srcMat.getBaseColorFactor()).setBaseColorTexture(tex(base, new Uint8Array(cleaned)))
    .setMetallicFactor(srcMat.getMetallicFactor()).setRoughnessFactor(srcMat.getRoughnessFactor())
    .setMetallicRoughnessTexture(tex(srcMat.getMetallicRoughnessTexture()))
  const sub = (a, b) => a.map((v, i) => v - b[i])
  const foot = [0, ROBOT.foot, 0]
  const meshOf = (name, items, origin) => {
    const mesh = out.createMesh(name)
    for (const { prim, world } of items) mesh.addPrimitive(copyPrim(out, buffer, prim, mul(T(...origin.map((v) => -v)), world), mat, true))
    return out.createNode(name).setMesh(mesh)
  }
  const root = out.createNode('Robot')
  const j2 = out.createNode('J2').setTranslation(sub(ROBOT.j2, foot))
  const j3 = out.createNode('J3').setTranslation(sub(ROBOT.j3, ROBOT.j2))
  const j4 = out.createNode('J4').setTranslation(sub(ROBOT.j4, ROBOT.j3)).setExtras({ flange: sub(ROBOT.flange, ROBOT.j4) })
  root.addChild(meshOf('Base', part('003'), foot)).addChild(j2)
  j2.addChild(meshOf('Link1', part('004'), ROBOT.j2)).addChild(j3)
  j3.addChild(meshOf('Link2', part('005'), ROBOT.j3)).addChild(j4)
  j4.addChild(meshOf('Wrist', ['006', '007', '008', '009', '010', '011'].flatMap(part), ROBOT.j4))
  root.setExtras({ links: [sub(ROBOT.j3, ROBOT.j2), sub(ROBOT.j4, ROBOT.j3)].map((d) => +Math.hypot(...d).toFixed(4)) })
  scene.addChild(root)
  const { lo, hi } = bounds(primsUnder(root))
  return { out, name: 'paint-robot', report: `links ${root.getExtras().links.join(', ')} m; size ${sub(hi, lo).map((v) => v.toFixed(3)).join(' x ')} m` }
}

// ---------------------------------------------------------------- Spray gun
// Scaled to 0.28 m long. Barrel along +x with the nozzle at +x; origin at the back of the barrel, on its axis, so it
// bolts onto a flange or carriage pointing the way it sprays.
async function gun() {
  const src = await io.read(path.join(SRC, 'spray_gun/scene.gltf'))
  const items = primsUnder(byName(src, 'Spray gun.001'))
  const { lo, hi } = bounds(items)
  // barrel axis: the average y, z of the vertices at the nozzle end
  let sy = 0, sz = 0, n = 0
  for (const { prim, world } of items) {
    const a = prim.getAttribute('POSITION'), v = []
    for (let i = 0; i < a.getCount(); i++) {
      const w = apply(world, a.getElement(i, v))
      if (w[0] > hi[0] - 0.02 * (hi[0] - lo[0])) { sy += w[1]; sz += w[2]; n++ }
    }
  }
  const k = 0.28 / (hi[0] - lo[0])
  const m = mul(S(k, k, k), T(-lo[0], -sy / n, -sz / n))
  const { out, buffer, scene } = newDoc()
  const mesh = out.createMesh('Gun')
  for (const [i, { prim, world }] of items.entries()) {
    const mat = out.createMaterial(i === 0 ? 'GunBody' : 'GunBand').setBaseColorFactor(i === 0 ? [0.55, 0.58, 0.6, 1] : [0.2, 0.22, 0.24, 1]).setMetallicFactor(0.6).setRoughnessFactor(0.35)
    mesh.addPrimitive(copyPrim(out, buffer, prim, mul(m, world), mat))
  }
  scene.addChild(out.createNode('Gun').setMesh(mesh))
  return { out, name: 'spray-gun', report: `source length ${(hi[0] - lo[0]).toFixed(1)} units, scale ${k.toExponential(3)}` }
}

// ---------------------------------------------------------------- Generic passenger car pack: the floor's traffic
// The ten bodies, painted panels only (no glass, lights or wheels), each its own node named after its type, front toward
// +x, centred on x and z, its lowest point at y = 0. The source stands them in a circle on a turntable (dropped); every
// body node's rotation is yaw x Rx(-90deg), and with no yaw a car faces +z, so: Rx(-90deg), then a quarter turn about y.
async function cars() {
  const src = await io.read(path.join(SRC, 'generic_passenger_car_pack/scene.gltf'))
  const { out, buffer, scene } = newDoc()
  const paint = out.createMaterial('Paint').setBaseColorFactor([0.7, 0.7, 0.7, 1]).setRoughnessFactor(0.45).setMetallicFactor(0.2)
  const sizes = []
  const bodies = src.getRoot().listNodes().filter((n) => /body$/i.test(n.getName()))
  for (const b of bodies) {
    const items = primsUnder(b).filter(({ prim }) => /^Body/.test(prim.getMaterial()?.getName() ?? ''))
    let face = mul(RY(Math.PI / 2), mul(RX(-Math.PI / 2), S(0.001, 0.001, 0.001))) // mm -> m, as the source root does
    // the body node's own transform minus its yaw and position: bake from the node's local frame
    const local = items.map(({ prim, world }) => ({ prim, world: mul(invertRigid(b.getWorldMatrix()), world) }))
    // one body (the Coupe) is also yawed inside its own mesh: line its footprint's long axis up with x
    const yaw = footprintYaw(local, face)
    if (Math.abs(yaw) > (3 * Math.PI) / 180) face = mul(RY(yaw + (FLIP[b.getName()] ? Math.PI : 0)), face)
    const { lo, hi } = bounds(local, face)
    const m = mul(T(-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2), face)
    const name = b.getName().replace(/\s*body$/i, '').replace(/^./, (c) => c.toUpperCase())
    const mesh = out.createMesh(name)
    for (const { prim, world } of local) mesh.addPrimitive(copyPrim(out, buffer, prim, mul(m, world), paint))
    scene.addChild(out.createNode(name).setMesh(mesh))
    sizes.push(`${name}${Math.abs(yaw) > 0.05 ? ` (yaw ${(yaw * 180 / Math.PI).toFixed(1)}deg fixed)` : ""} ${(hi[0] - lo[0]).toFixed(2)}x${(hi[1] - lo[1]).toFixed(2)}x${(hi[2] - lo[2]).toFixed(2)}`)
  }
  return { out, name: 'cars', report: sizes.join('; ') }
}

/** Bodies whose long axis, once aligned, points backwards (checked by eye in the inspector). */
const FLIP = { 'Coupe Body': true }

/** Angle of the principal axis of the x-z footprint (vertex positions), from +x toward +z. */
function footprintYaw(items, pre) {
  let n = 0, mx = 0, mz = 0, sxx = 0, szz = 0, sxz = 0
  const pts = []
  for (const { prim, world } of items) {
    const m = mul(pre, world), a = prim.getAttribute('POSITION'), v = []
    for (let i = 0; i < a.getCount(); i++) { const w = apply(m, a.getElement(i, v)); pts.push(w); mx += w[0]; mz += w[2]; n++ }
  }
  mx /= n; mz /= n
  for (const [x, , z] of pts) { sxx += (x - mx) ** 2; szz += (z - mz) ** 2; sxz += (x - mx) * (z - mz) }
  return 0.5 * Math.atan2(2 * sxz, sxx - szz)
}

/** Inverse of a matrix that is rotation x uniform scale + translation. */
function invertRigid(m) {
  const s2 = m[0] * m[0] + m[1] * m[1] + m[2] * m[2]
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1].map((v, i) => (i % 4 === 3 ? v : v / s2))
  const t = apply(r, [m[12], m[13], m[14]])
  return [...r.slice(0, 12), -t[0], -t[1], -t[2], 1]
}

// ---------------------------------------------------------------- write, then optimise with the CLI
const DEST = { 'ace-shell': 'public/sims', 'paint-robot': 'public/sims', 'spray-gun': 'public/sims', cars: 'public/models' }
const SIMPLIFY = { cars: ['--simplify-ratio', '0.5', '--simplify-error', '0.0005'] }
const only = process.argv.slice(2)
for (const make of [ace, robot, gun, cars]) {
  if (only.length && !only.includes(make.name)) continue
  const { out, name, report } = await make()
  const raw = path.join(TMP, `${name}.glb`)
  await io.write(raw, out)
  const dest = path.join(WEB, DEST[name], `${name}.glb`)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  execFileSync(process.execPath, [
    path.join(WEB, 'node_modules/@gltf-transform/cli/bin/cli.js'), 'optimize', raw, dest,
    '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '512',
    '--join', 'false', '--flatten', 'false', '--instance', 'false', '--palette', 'false',
    ...(SIMPLIFY[name] ?? ['--simplify', 'false']),
  ], { stdio: ['ignore', 'ignore', 'inherit'] })
  const kb = (f) => (fs.statSync(f).size / 1024).toFixed(0)
  console.log(`${name}: ${report}\n  ${kb(raw)} KB -> ${path.relative(WEB, dest)} ${kb(dest)} KB`)
}
