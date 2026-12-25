// Builds the 3D world's models (booth, conveyor, robot, car, the aisle's instruments) with Blender and compresses them for the web.
//   node scripts/models/world.mjs            all three detail levels
//   node scripts/models/world.mjs high       one of them
//   ONLY=car node scripts/models/world.mjs   one model (or several: ONLY=car,robot)
// The shapes are in scripts/models/blender/. Result: public/models/world/{booth,robot,car,aisle}-{high,medium,low}.glb (the aisle has no high version)
import { execFile } from "node:child_process"
import { mkdirSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const run = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const WEB = resolve(HERE, "../..")
const RAW = join(WEB, "models-src/_build")
const OUT = join(WEB, "public/models/world")
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe"
const CLI = join(WEB, "node_modules/@gltf-transform/cli/bin/cli.js")
mkdirSync(RAW, { recursive: true })
mkdirSync(OUT, { recursive: true })

const names = (process.env.ONLY ?? "booth,robot,car,aisle").split(",")
const levels = process.argv.length > 2 ? process.argv.slice(2) : ["high", "medium", "low"]
await Promise.all(levels.map(async (level) => {
  const { stdout } = await run(BLENDER, ["--background", "--python-exit-code", "1", "--python", join(HERE, "blender/export.py"), "--", RAW, level, names.join(",")], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" }, maxBuffer: 1 << 26 }).catch((e) => {
    throw new Error(e.stderr)
  })
  await Promise.all(names.filter((name) => name !== "aisle" || level !== "high").map(async (name) => {
    const [raw, dest] = [join(RAW, `${name}-${level}.glb`), join(OUT, `${name}-${level}.glb`)]
    await run(process.execPath, [CLI, "optimize", raw, dest, "--compress", "meshopt", "--simplify", "false", "--join", "false", "--flatten", "false", "--instance", "false", "--palette", "false"])
    console.log(`${name}-${level}: ${stdout.match(new RegExp(`TRIS ${name} ${level} (\\d+)`))[1]} triangles, ${(statSync(dest).size / 1024).toFixed(0)} KB`)
  }))
}))
