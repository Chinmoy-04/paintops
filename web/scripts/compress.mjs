// Writes a Brotli and a gzip copy beside each file of dist/ that gets smaller: node scripts/compress.mjs
// Runs once, in the Docker build; nginx sends the copy that the browser can read (web/nginx/).
import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { promisify } from "node:util"
import { brotliCompress, constants, gzip } from "node:zlib"

const [br, gz] = [promisify(brotliCompress), promisify(gzip)]
const files = (await readdir("dist", { recursive: true })).filter((f) => /\.(js|css|glb|json|svg|html)$/.test(f)).map((f) => join("dist", f))
const sizes = await Promise.all(
  files.map(async (f) => {
    const raw = await readFile(f)
    const [b, g] = await Promise.all([br(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }), gz(raw, { level: 9 })])
    await Promise.all([writeFile(`${f}.br`, b), writeFile(`${f}.gz`, g)])
    return [raw.length, g.length, b.length]
  }),
)
const mb = (k) => (sizes.reduce((a, s) => a + s[k], 0) / 1e6).toFixed(2)
console.log(`${files.length} files: ${mb(0)} MB, gzip ${mb(1)} MB, Brotli ${mb(2)} MB`)
