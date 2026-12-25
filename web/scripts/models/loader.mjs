// Renders the loading screen's car with Blender (scripts/models/blender/loader.py): an ink drawing (its lines and its shape), the primer and the finished
// paint of every theme, from the side (wide screens) and from above (upright ones). Run it after a change to the car or a theme's paint.
//   node scripts/models/loader.mjs             everything
//   node scripts/models/loader.mjs line,red    some of the pictures (none: only compress the last ones again)
// Result: public/world/load/{side,top}-{line,fill,primer,<theme>}.webp
import { execFile } from "node:child_process"
import { mkdirSync, readdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const sharp = createRequire(createRequire(import.meta.url).resolve("@gltf-transform/cli"))("sharp") // see shoot.mjs
const HERE = dirname(fileURLToPath(import.meta.url))
const RAW = resolve(HERE, "../../models-src/_build/load")
const OUT = resolve(HERE, "../../public/world/load")
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe"
mkdirSync(RAW, { recursive: true })
mkdirSync(OUT, { recursive: true })

const some = process.argv.slice(2)
await Promise.all(["side", "top"].map((view) => promisify(execFile)(BLENDER, ["--background", "--python-exit-code", "1", "--python", join(HERE, "blender/loader.py"), "--", RAW, view, ...some], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" }, maxBuffer: 1 << 26 })))

await Promise.all(readdirSync(RAW).map(async (file) => {
  const image = sharp(join(RAW, file))
  const { width, height } = await image.metadata()
  // a lighter shadow: what lies outside the car's shape keeps two thirds of its strength
  const soft = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill-opacity=".62"/></svg>`)
  const keep = await sharp(join(RAW, `${file.split("-")[0]}-fill.png`)).composite([{ input: soft, blend: "dest-over" }]).png().toBuffer()
  // the shadow ends before the picture does
  const fade = (x2, y2) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><linearGradient id="g" x2="${x2}" y2="${y2}"><stop stop-opacity="0"/><stop offset=".085"/><stop offset=".915"/><stop offset="1" stop-opacity="0"/></linearGradient><rect width="100%" height="100%" fill="url(#g)"/></svg>`)
  const edges = file.startsWith("side") ? [fade(1, 0)] : [fade(1, 0), fade(0, 1)]
  const { size } = await sharp(await image.composite([keep, ...edges].map((input) => ({ input, blend: "dest-in" }))).png().toBuffer())
    .resize({ width: file.startsWith("side") ? 2240 : 860 })
    .webp({ quality: 80, alphaQuality: /line|fill/.test(file) ? 70 : 85, effort: 6 })
    .toFile(join(OUT, file.replace(".png", ".webp")))
  console.log(`${file.replace(".png", "")}: ${(size / 1024).toFixed(0)} KB`)
}))
