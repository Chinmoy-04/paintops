// Renders the stills behind every page (public/world/*.webp) from the live 3D world: the picture before the scene has
// loaded, and the whole picture with reduced motion or without WebGL. Run it after a change to the world:
//   npm run dev        (and the API, so no page shows an error)
//   node scripts/stills.mjs
import { spawnSync } from "node:child_process"
import { rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CHAPTERS, PLACES } from "../src/world/stations.ts"

const BASE = process.env.UI ?? "http://localhost:5173/"
const hide = `(() => { const s = document.createElement("style"); s.textContent = "#root > :not(.world-layer), .work-scrim, .layer-names { opacity: 0 !important }"; document.head.append(s) })()`
// Where each chapter's picture is complete.
const at = (i) =>
  `(() => { const t = [...document.querySelectorAll("[data-chapter]")].map((e) => e.getBoundingClientRect().top + scrollY); const i = ${i};
    window.scrollTo({ top: i < ${CHAPTERS.length - 1} ? t[i] + (t[i + 1] - t[i]) * ([0, 0.06, 0.12, 0.12, 0.06, 0.3, 0.27, 0.66][i]) : t[i], behavior: "instant" }) })()`
// A place needs a page of its own kind; pages with an id accept any id, because only the scene is shown.
const hash = { investigation: "#/investigations/x", compare: "#/compare/x/y" }

const jobs = []
for (const [suffix, w, h, quality] of [["", 1600, 900, 74], ["-m", 430, 932, 70]]) {
  const story = CHAPTERS.map((_, i) => ({ eval: at(i), settle: 500, quality, out: `public/world/story-${i}${suffix}.webp` }))
  for (const part of [story.slice(0, 3), story.slice(3, 6), story.slice(6)]) jobs.push({ url: `${BASE}?tier=high#/`, w, h, dpr: suffix ? 1.5 : 1, after: 2500, steps: [{ eval: hide, settle: 50 }, ...part] })
  jobs.push({ url: `${BASE}?tier=high&plan#/`, w, h, dpr: suffix ? 1.5 : 1, after: 2500, quality, eval: hide, settle: 300, out: `public/world/plan${suffix}.webp` })
  for (const p of Object.keys(PLACES)) jobs.push({ url: `${BASE}?tier=high${hash[p] ?? `#/${p}`}`, w, h, dpr: suffix ? 1.5 : 1, quality, eval: hide, settle: 300, out: `public/world/${p}${suffix}.webp` })
}
const file = join(tmpdir(), "paintops-stills.json")
writeFileSync(file, JSON.stringify(jobs))
const { status } = spawnSync(process.execPath, ["scripts/shoot.mjs", file], { stdio: "inherit" })
rmSync(file)
process.exit(status ?? 1)
