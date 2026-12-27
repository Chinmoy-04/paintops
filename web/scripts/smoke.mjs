// Opens every page and takes one case from report to ticket, as a reader would: node scripts/smoke.mjs
// Needs the API and the web app on a port the API accepts (UI=http://localhost:5173/ by default). Fails on a console error, a missing
// title or heading, an error box, a control without a name, or a page wider than the screen. No 3D, so it runs without a graphics card.
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const UI = process.env.UI ?? "http://localhost:5173/"
const until = (test, what, ms = 25_000) => `new Promise((done, fail) => { const t0 = Date.now(); const look = () => { const x = (() => { ${test} })(); if (x) done(x === true ? undefined : x); else if (Date.now() - t0 > ${ms}) fail(new Error(${JSON.stringify(`waited in vain for ${what}`)} + " at " + location.hash + ": " + document.querySelector("main")?.innerText.slice(0, 300))); else setTimeout(look, 100) }; look() })`
const button = (text) => `[...document.querySelectorAll("main button")].find((b) => !b.disabled && b.innerText.trim() === ${JSON.stringify(text)})`

const PAGES = {
  "": "Agents that investigate", demo: "Agents that investigate", control: "Control room", "booths/BOOTH-07": "Booth 7", review: "Review inbox", tickets: "Tickets",
  workflows: "Workflows", retrieval: "Retrieval", graph: "Knowledge graph", observability: "Observability", "recorded/booth03_orange_peel": "Orange peel",
}
const open = (hash, heading) => ({
  settle: 0,
  eval: `(location.hash = "#/${hash}", ${until(`return document.querySelector("h1")?.innerText.replace(/\\s+/g, " ").includes(${JSON.stringify(heading)}) && !document.querySelector("[data-slot=skeleton]")`, `"${heading}"`)}).then(() => {
    const seen = (e) => e.getClientRects().length > 0
    const name = (e) => (e.getAttribute("aria-label") || e.labels?.[0]?.textContent || document.getElementById(e.getAttribute("aria-labelledby"))?.textContent || e.textContent || e.placeholder || "").trim()
    const wrong = [
      [...document.querySelectorAll("[data-slot=alert-title]")].find((e) => /could not/i.test(e.innerText))?.parentElement.innerText,
      document.documentElement.scrollWidth > innerWidth && "wider than the screen",
      !document.title.includes("PaintOps") && "no title",
      ...[...document.querySelectorAll("a[href], button, input, select, textarea")].filter((e) => seen(e) && !name(e)).map((e) => "no name: " + e.outerHTML.slice(0, 120)),
    ].filter(Boolean)
    if (wrong.length) throw new Error(${JSON.stringify(`#/${hash}: `)} + wrong.join("; "))
    return ${JSON.stringify(`ok #/${hash}`)}
  })`,
})
const pages = Object.entries(PAGES).map(([hash, heading]) => open(hash, heading))
const fromReportToTicket = [
  { settle: 0, eval: until(`const b = ${button("Start the investigation")}; if (b) { localStorage.setItem("paintops.reviewer", "Smoke test"); b.click() } return !!b`, "the start button") },
  { settle: 0, eval: until(`const b = ${button("Skip ahead")}; if (b) b.click(); return !!document.querySelector("#decision")`, "the decision") },
  { settle: 0, eval: until(`const b = [...document.querySelectorAll("#decision button")].find((b) => !b.disabled && b.innerText.trim().startsWith("Approve")); if (b) b.click(); return !!b`, "the approve button") },
  { settle: 0, eval: until(`return document.querySelector("main").innerText.includes("One ticket was created") && "ok report, decision, ticket"`, "the ticket") },
]
const base = { reduced: true, after: 0, wait: 15_000 }
const jobs = [
  { ...base, url: `${UI}#/control`, steps: pages },
  { ...base, url: `${UI}#/control`, w: 390, h: 844, steps: pages },
  { ...base, url: `${UI}#/demo`, steps: fromReportToTicket },
]
// the first search after the API's start loads the search models, which takes longer than a page may
const warm = await fetch(`${process.env.API ?? "http://localhost:8000"}/api/rag/search?q=orange+peel`, { signal: AbortSignal.timeout(180_000) })
if (!warm.ok) throw new Error(`the API's search answers ${warm.status}`)
const dir = mkdtempSync(join(tmpdir(), "smoke-"))
writeFileSync(join(dir, "jobs.json"), JSON.stringify(jobs))
let out = ""
const run = spawn(process.execPath, [join(import.meta.dirname, "shoot.mjs"), join(dir, "jobs.json")])
for (const s of [run.stdout, run.stderr]) s.on("data", (d) => (process.stdout.write(d), (out += d)))
const code = await new Promise((r) => run.on("close", r))
rmSync(dir, { recursive: true, force: true })
const passed = out.split(": ok ").length - 1
const wanted = pages.length * 2 + 1
const problems = out.split("\n").filter((l) => l.startsWith("  ! ") && !/THREE\.Clock|Reduced Motion/.test(l)).length
console.log(`${passed} of ${wanted} checks passed, ${problems} console problems`)
process.exit(code || passed !== wanted || problems ? 1 : 0)
