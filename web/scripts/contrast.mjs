// Measures text contrast over the real picture, 3D included: node scripts/contrast.mjs [width] [height]
// Needs the dev server. For every line of text on screen it hides the text, reads the pixels behind it, and compares
// the text colour with the darkest and the brightest 5 % of them, whichever is worse. Prints what is below 4.5:1 (3:1 if large).
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CHAPTERS, LAST } from "../src/world/stations.ts"

const sharp = createRequire(createRequire(import.meta.url).resolve("@gltf-transform/cli"))("sharp")
const [w = 1440, h = 900] = process.argv.slice(2).map(Number)
const BASE = process.env.UI ?? "http://localhost:5173/"
const dir = mkdtempSync(join(tmpdir(), "contrast-"))
const collect = `(() => {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); const out = []
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n; (n = walk.nextNode()); ) {
    const el = n.parentElement; if (!n.data.trim() || el.closest(".sr-only, [data-slot=button], svg, .next-stop, :disabled, details:not([open]) > :not(summary)")) continue
    const cs = getComputedStyle(el); if (cs.visibility === "hidden" || +cs.opacity === 0) continue
    const r = document.createRange(); r.selectNodeContents(n)
    for (const b of r.getClientRects()) {
      if (b.width < 8 || b.top < 0 || b.bottom > innerHeight || b.left < 0 || b.right > innerWidth) continue
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (!top || !(el.contains(top) || top.contains(el))) continue
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = cs.color; ctx.fillRect(0, 0, 1, 1); const c = ctx.getImageData(0, 0, 1, 1).data
      out.push({ t: n.data.trim().slice(0, 40), x: b.left, y: b.top, w: b.width, h: b.height, c: [...c], big: parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.6 && +cs.fontWeight >= 700) })
    }
  }
  const s = document.createElement("style"); s.id = "nt"; s.textContent = "*{transition:none!important;color:transparent!important;-webkit-text-fill-color:transparent!important}"; document.head.append(s)
  return JSON.stringify(out) })()`
const go = (p) => `(() => { document.getElementById("nt")?.remove(); const t = [...document.querySelectorAll("[data-chapter]")].map((e) => e.getBoundingClientRect().top + scrollY);
  const i = ${Math.floor(p)}; scrollTo({ top: i < ${LAST} ? t[i] + (t[i + 1] - t[i]) * ${p % 1} : t[i], behavior: "instant" }) })()`
const views = CHAPTERS.map((_, i) => i + (i < LAST ? 0.12 : 0)).concat(2.3, 2.5, 2.7, 3.35, 4.25, 4.45, 4.65, 5.05, 5.4, 6.35, 6.5, 7.35, 7.6)
const pages = ["control", "booths/BOOTH-03", "review", "tickets", "workflows", "observability", "retrieval", "graph", "graph/BC-SILVER-455", ...(process.env.EXTRA?.split(",") ?? [])]
const story = views.map((p) => [{ eval: go(p), settle: 900 }, { eval: collect, settle: 150, out: join(dir, `ch${p}.png`) }])
// a fresh browser freezes for some seconds while it compiles the shaders, and the text's fade with it: wait that out
const jobs = [0, 1, 2].map((k) => ({ url: `${BASE}#/`, w, h, after: 9000, steps: story.filter((_, i) => i % 3 === k).flat() }))
// one page load for all app pages: only the hash changes
jobs.push({ url: `${BASE}#/control`, w, h, steps: pages.flatMap((p) => [
  { eval: `(() => { document.getElementById("nt")?.remove(); location.hash = "#/${p}" })()`, settle: 1100 },
  { eval: collect, settle: 150, out: join(dir, `${p.replaceAll("/", "_")}.png`) },
]) })
writeFileSync(join(dir, "jobs.json"), JSON.stringify(jobs))
const r = spawnSync(process.execPath, ["scripts/shoot.mjs", join(dir, "jobs.json")], { encoding: "utf8", maxBuffer: 1e8 })

const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const lum = (a, b, c) => 0.2126 * lin(a) + 0.7152 * lin(b) + 0.0722 * lin(c)
let n = 0
let bad = 0
for (const line of r.stdout.split("\n")) {
  const m = line.match(/^(.*\.png): (\[.*\])$/)
  if (!m) continue
  const { data, info } = await sharp(readFileSync(m[1])).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  for (const t of JSON.parse(m[2])) {
    const ls = []
    for (let y = Math.floor(t.y); y < t.y + t.h; y += 2) for (let x = Math.floor(t.x); x < t.x + t.w; x += 2) {
      const i = (y * info.width + x) * 3
      ls.push([lum(data[i], data[i + 1], data[i + 2]), i])
    }
    ls.sort((a, b) => a[0] - b[0])
    const a = t.c[3] / 255
    const ratio = Math.min(...[0.05, 0.95].map((q) => {
      const [bg, i] = ls[Math.floor(ls.length * q)]
      const fg = lum(...[0, 1, 2].map((k) => t.c[k] * a + data[i + k] * (1 - a)))
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
    }))
    n++
    if (ratio < (t.big ? 3 : 4.5)) {
      bad++
      console.log(`${ratio.toFixed(2)}  ${m[1].split(/[\\/]/).pop().padEnd(18)} ${t.big ? "large" : "     "} "${t.t}"`)
    }
  }
}
rmSync(dir, { recursive: true, force: true })
console.log(`${w}x${h}: ${n} lines of text checked, ${bad} below the limit`)
if (!n) console.log(r.stdout.slice(-600), r.stderr.slice(-600))
