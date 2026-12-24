import assert from "node:assert/strict"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { NodeIO, type Node } from "@gltf-transform/core"
import { ALL_EXTENSIONS } from "@gltf-transform/extensions"
import { MeshoptDecoder } from "meshoptimizer"
import { armPose, pillarHeight, ROBOT, type RobotShape } from "../src/world/robot.ts"

// Poses the real robot model through its whole stroke and checks every point of the moving arm against the pillar.
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder })
const doc = await io.read(fileURLToPath(new URL("../public/models/world/robot-high.glb", import.meta.url)))
const node = (n: string) => doc.getRoot().listNodes().find((x) => x.getName() === n)!
const [J2, J3, J4] = ["J2", "J3", "J4"].map((n) => node(n).getTranslation())
const shape: RobotShape = { J2: { y: J2[1], z: J2[2] }, v1: [J3[1], J3[2]], v2: [J4[1], J4[2]], flange: node("J4").getExtras().flange as [number, number, number] }

/** A part's points in its joint's own axes. */
function points(part: Node): number[][] {
  const m = part.getMatrix()
  return part.getMesh()!.listPrimitives().flatMap((p) => {
    const a = p.getAttribute("POSITION")!
    return Array.from({ length: a.getCount() }, (_, i) => {
      const [x, y, z] = a.getElement(i, [])
      return [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r])
    })
  })
}
const turn = ([x, y, z]: number[], a: number) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]
const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i])

test("the robot arm never touches its own pillar", () => {
  const h = pillarHeight(shape)
  const parts = [points(node("Link1")), points(node("Link2")), [...points(node("Wrist")), ...points(node("Atomiser"))]]
  assert.ok(parts.every((p) => p.length > 100))
  let nearest = Infinity
  for (let i = 0; i <= 60; i++) {
    const [a2, a3, a4] = armPose(i / 60, shape)
    const place = [
      (p: number[]) => add(turn(p, a2), J2),
      (p: number[]) => add(turn(add(turn(p, a3), J3), a2), J2),
      (p: number[]) => add(turn(add(turn(add(turn(p, a4), J4), a3), J3), a2), J2),
    ]
    parts.forEach((pts, j) => {
      for (const p of pts) {
        const [x, y, z] = place[j](p) // the robot's foot is y = 0, so the pillar is everything below it
        const gap = Math.hypot(Math.max(0, Math.abs(x) - ROBOT.pillar / 2), Math.max(0, y), Math.max(0, Math.abs(z) - ROBOT.pillar / 2))
        nearest = Math.min(nearest, gap)
      }
    })
  }
  assert.ok(h > 1)
  const top = Math.max(...points(node("Pillar")).map((p) => p[1]))
  assert.ok(Math.abs(top - h) < 0.002, `the pillar is ${top} m high, the robot stands at ${h} m`)
  assert.ok(nearest > 0.03, `closest approach ${nearest.toFixed(3)} m`)
  console.log(`closest approach to the pillar: ${(nearest * 100).toFixed(1)} cm`)
})
