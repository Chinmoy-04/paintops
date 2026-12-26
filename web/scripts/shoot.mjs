// Screenshots of any page through headless Chrome and the DevTools protocol (no extra packages).
//   node scripts/shoot.mjs jobs.json        each job: {url, out, w, h, scroll, wait, eval, steps, ...}
//   node scripts/shoot.mjs --sheet out.webp cols cellWidth a.png b.png ...   one contact sheet
// Job fields: out (.png/.webp/.jpg), scroll (px, or "50%" of the page), wait (longest wait for the scene, ms), eval (JS run before
// the shot; its value is printed), reduced (prefers-reduced-motion), raw (do not wait for the camera), nogl (WebGL and WebGPU off), offline (API blocked).
// Every job prints console errors, so a set of shots is also a smoke test. Ported from the SubspaceAD site.
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

// sharp is the glTF tool's own dependency.
const sharp = createRequire(createRequire(import.meta.url).resolve("@gltf-transform/cli"))("sharp")
const args = process.argv.slice(2)

if (args[0] === "--sheet") {
  const [, out, cols, cell, ...files] = args
  const W = Number(cell)
  const cells = await Promise.all(files.map((f) => sharp(f).resize({ width: W }).png().toBuffer({ resolveWithObject: true })))
  const H = Math.max(...cells.map((c) => c.info.height))
  const n = Number(cols)
  const gap = 12
  mkdirSync(dirname(out), { recursive: true })
  await sharp({
    create: { width: n * (W + gap) + gap, height: Math.ceil(cells.length / n) * (H + gap) + gap, channels: 3, background: "#000" },
  })
    .composite(cells.map((c, i) => ({ input: c.data, left: gap + (i % n) * (W + gap), top: gap + Math.floor(i / n) * (H + gap) })))
    .webp({ quality: 82 })
    .toFile(out)
  console.log(out)
  process.exit(0)
}

const jobs = JSON.parse(readFileSync(args[0], "utf8"))
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let nextPort = Math.floor(Math.random() * 400)

async function withChrome(extraFlags, fn) {
  const port = 9400 + nextPort++
  const profile = join(tmpdir(), `shoot-${port}`)
  const proc = spawn(
    CHROME,
    ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--hide-scrollbars", "--no-first-run", "--enable-gpu", "--ignore-gpu-blocklist", ...(process.env.UNCAPPED ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : []), ...extraFlags, "about:blank"],
    { stdio: "ignore" },
  )
  try {
    let target
    for (let i = 0; i < 60 && !target; i++) {
      try {
        target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page")
      } catch {
        // Chrome is still starting
      }
      if (!target) await sleep(200)
    }
    if (!target) throw new Error("Chrome did not start")
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((r) => ws.addEventListener("open", r, { once: true }))
    let id = 0
    const pending = new Map()
    const problems = []
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(e.data)
      if (msg.id) return void (pending.get(msg.id)?.(msg), pending.delete(msg.id))
      if (msg.method === "Runtime.exceptionThrown") problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
      if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(msg.params.type))
        problems.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(" ")}`)
    })
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const n = ++id
        setTimeout(() => pending.delete(n) && reject(new Error(`${method}: no answer in 30 s`)), 30_000).unref()
        pending.set(n, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)))
        ws.send(JSON.stringify({ id: n, method, params }))
      })
    await fn(send, problems)
    ws.close()
  } finally {
    proc.kill()
    await sleep(400)
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {
      // Windows can hold the profile a moment longer; it is in the temp folder
    }
  }
}

const run = async (send, problems, list) => {
  await send("Page.enable")
  await send("Runtime.enable")
  await send("Network.enable")
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  for (const j of list) {
    const { w = 1440, h = 900, wait = 9000 } = j
    problems.length = 0
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: j.dpr ?? 1, mobile: w < 768 })
    await send("Emulation.setTouchEmulationEnabled", { enabled: w < 768 })
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: j.reduced ? "reduce" : "no-preference" }] })
    await send("Network.setBlockedURLs", { urls: j.offline ? ["*:8000/*", ...(process.env.API ? [`${process.env.API}/*`] : [])] : [] })
    await send("Page.navigate", { url: "about:blank" })
    await send("Page.navigate", { url: j.url })
    // Ready = the 3D world has drawn some frames (or has come to rest) and nothing is loading; `wait` is the limit.
    for (let t = 0; t < wait; t += 250) {
      await sleep(250)
      const ready = await evaluate(
        `document.readyState === "complete" && !document.querySelector('[data-slot=skeleton]') && (window.__world ? window.__world.frames > 30 || (window.__world.frames > 3 && !window.__world.moving) : ${Boolean(j.nogl || j.reduced)}) && document.fonts.status === "loaded"`,
      ).catch(() => false)
      if (ready) break
    }
    await sleep(j.after ?? 900)
    // `steps` takes several shots from one page load, which is much faster than loading the page for each.
    for (const step of j.steps ?? [j]) {
      if (step.scroll !== undefined) {
        const s = JSON.stringify(step.scroll)
        await evaluate(`(() => { const s = ${s}; const max = document.documentElement.scrollHeight - innerHeight;
          window.scrollTo({ top: typeof s === "string" ? (parseFloat(s) / 100) * max : s, behavior: "instant" }) })()`)
        await sleep(step.settle ?? j.settle ?? 1300)
      }
      if (step.eval) {
        const v = await evaluate(step.eval)
        if (v !== undefined) console.log(`${step.out ?? j.url}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
        await sleep(step.settle ?? j.settle ?? 800)
      }
      // the camera glides to its place: wait until it has arrived
      for (let t = 0; !(step.raw ?? j.raw) && t < 6000 && (await evaluate("window.__world?.moving === true")); t += 150) await sleep(150)
      if (step.out) {
        const { data } = await send("Page.captureScreenshot", { format: "png" })
        mkdirSync(dirname(step.out), { recursive: true })
        const png = Buffer.from(data, "base64")
        if (step.out.endsWith(".png")) writeFileSync(step.out, png)
        else await sharp(png).webp({ quality: step.quality ?? 80 }).toFile(step.out)
        console.log(step.out)
      }
    }
    for (const p of new Set(problems)) console.log(`  ! ${p.slice(0, 600)}`)
  }
}

// Shots do not depend on each other, so a few browsers share the list. Use JOBS=1 when measuring frame times, with UNCAPPED=1 to
// see past the display's refresh rate.
const WORKERS = Number(process.env.JOBS ?? 3)
const batches = []
for (const nogl of [false, true]) {
  const list = jobs.filter((j) => Boolean(j.nogl) === nogl)
  const n = Math.min(WORKERS, list.length)
  for (let i = 0; i < n; i++) batches.push([nogl ? ["--disable-gpu", "--disable-3d-apis", "--disable-features=WebGPU"] : [], list.filter((_, k) => k % n === i)])
}
for (let i = 0; i < batches.length; i += WORKERS)
  await Promise.all(batches.slice(i, i + WORKERS).map(([flags, list]) => withChrome(flags, (send, problems) => run(send, problems, list))))
