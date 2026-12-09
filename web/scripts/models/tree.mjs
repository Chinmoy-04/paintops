// Prints a glTF file's node tree: name, local transform, mesh (triangles, material),
// so you can see which parts are separate nodes before writing code against a model.
// Usage: node scripts/models/tree.mjs <file.gltf|file.glb>
import { NodeIO } from '@gltf-transform/core'

const io = new NodeIO()
const doc = await io.read(process.argv[2])
const fmt = (a) => a.map((v) => +v.toFixed(3)).join(',')

function triangles(mesh) {
  return mesh.listPrimitives().reduce((n, p) => {
    const count = p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()
    return n + count / 3
  }, 0)
}

function print(node, depth) {
  const parts = [`${'  '.repeat(depth)}${node.getName() || '(no name)'}`]
  const [t, r, s] = [node.getTranslation(), node.getRotation(), node.getScale()]
  if (t.some((v) => v !== 0)) parts.push(`t=${fmt(t)}`)
  if (r[3] !== 1) parts.push(`r=${fmt(r)}`)
  if (s.some((v) => v !== 1)) parts.push(`s=${fmt(s)}`)
  const mesh = node.getMesh()
  if (mesh) {
    const mats = mesh.listPrimitives().map((p) => p.getMaterial()?.getName()).join('+')
    parts.push(`mesh=${mesh.getName()} tris=${triangles(mesh)} mat=${mats}`)
  }
  console.log(parts.join('  '))
  for (const child of node.listChildren()) print(child, depth + 1)
}

for (const scene of doc.getRoot().listScenes()) {
  for (const node of scene.listChildren()) print(node, 0)
}
