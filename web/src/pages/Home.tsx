import { useGSAP } from "@gsap/react"
import gsap from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { ReactLenis, useLenis, type LenisRef } from "lenis/react"
import { ChevronDownIcon, PlayIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ScenarioList } from "@/components/demo/ScenarioList"
import { Loading } from "@/components/site/Loading"
import { Painted } from "@/components/site/Painted"
import { SiteHeader } from "@/components/site/SiteHeader"
import { SyntheticStamp } from "@/components/status"
import { buttonVariants } from "@/components/ui/button"
import { DECISIONS, DEMO, INVESTIGATORS, LESSONS, MODEL_CREDITS, NUMBERS, OPENING, PERSON, PROBLEM, STACK } from "@/content/story"
import { href, type Route } from "@/lib/router"
import { cn } from "@/lib/utils"
import { CHAPTERS, LAST, layerNow, LIT, progressAt, storyState } from "@/world/stations"
import { useLoading } from "@/world/loading"
import { setDay, setWorld, world } from "@/world/store"

gsap.registerPlugin(ScrollTrigger)

// After a reload the reader is back where they were; only later visits open at the top. The browser's own way of doing
// this races with the measuring below, so the place in the story is kept here.
const PLACE = "paintops-story"
const reloaded = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload"
let navigated = false
window.addEventListener("hashchange", () => (navigated = true), { once: true })

/**
 * Home: the story as one scroll in nine chapters, over the 3D world. The page's own scroll position is the only
 * clock; the world reads it as a fractional chapter. #/demo is the same page, opened at the last chapter.
 */
export function Home({ route }: { route: Route }) {
  const lenis = useRef<LenisRef>(null)
  // One frame loop: GSAP's ticker moves Lenis, and Lenis tells ScrollTrigger.
  useEffect(() => {
    const raf = (t: number) => lenis.current?.lenis?.raf(t * 1000)
    gsap.ticker.add(raf)
    gsap.ticker.lagSmoothing(0)
    return () => {
      gsap.ticker.remove(raf)
      gsap.ticker.lagSmoothing(500, 33)
    }
  }, [])
  return (
    <>
      <ReactLenis root ref={lenis} options={{ autoRaf: false, lerp: 0.11 }} />
      <Story route={route} />
    </>
  )
}

function Story({ route }: { route: Route }) {
  const root = useRef<HTMLDivElement>(null)
  const tops = useRef<number[]>([])
  const [chapter, setChapter] = useState(route.name === "demo" ? LAST : 0)
  const [step, setStep] = useState(0) // the fraction inside the chapter, in twentieths: enough for the step lists
  const [layer, setLayer] = useState(-1) // which layer of the booth is being taken off (chapter 7)
  const lenis = useLenis(ScrollTrigger.update)
  const loading = useLoading((l) => l.up)
  const gone = useLoading((l) => l.gone)
  useEffect(() => {
    if (loading) lenis?.stop()
    else lenis?.start()
  }, [loading, lenis])

  useGSAP(
    () => {
      const measure = () => {
        tops.current = [...root.current!.querySelectorAll<HTMLElement>("[data-chapter]")].map((s) => s.getBoundingClientRect().top + window.scrollY)
      }
      const read = () => {
        const progress = progressAt(window.scrollY, tops.current)
        const now = place(root.current!, tops.current)
        setWorld({ view: { kind: "story", progress, chapter: now } })
        // without the live world nothing else sets the light: take it from the still that is shown
        if (!world.live) setDay(LIT[now] ? 1 : 0)
        setChapter(now)
        setLayer(progress > 7 && progress < 7.74 ? layerNow(storyState(progress).explode) : -1)
        setStep(Math.floor((progress % 1) * 20) / 20)
      }
      measure()
      ScrollTrigger.create({
        trigger: root.current,
        start: 0,
        end: "max",
        onRefresh: () => {
          measure()
          read()
        },
        onUpdate: read,
      })
      read()
    },
    { scope: root },
  )
  // The display face changes the line breaks: measure again when it has loaded.
  useEffect(() => void document.fonts.ready.then(() => ScrollTrigger.refresh()), [])
  useEffect(() => {
    const keep = () => sessionStorage.setItem(PLACE, String(progressAt(window.scrollY, tops.current)))
    window.addEventListener("pagehide", keep)
    return () => window.removeEventListener("pagehide", keep)
  }, [])

  const goTo = (i: number, fraction = 0.02, immediate = false) => {
    const t = tops.current
    if (!t.length) return
    const y = t[i] + (i < LAST ? (t[i + 1] - t[i]) * fraction : 0)
    if (lenis && !immediate) lenis.scrollTo(y, { duration: 1.4 })
    else window.scrollTo({ top: y, behavior: "instant" })
  }

  // The route chooses where the page opens; after that the reader scrolls freely.
  useLayoutEffect(() => {
    if (!navigated && route.name === "home") {
      const place = Number(sessionStorage.getItem(PLACE))
      const back = () => goTo(Math.floor(place), place % 1, true)
      if (reloaded && place) {
        back()
        void document.fonts.ready.then(() => requestAnimationFrame(back)) // the display face moved the chapters a little
      }
      return
    }
    const y = route.name === "demo" ? (tops.current[LAST] ?? 0) : 0
    window.scrollTo({ top: y, behavior: "instant" })
    lenis?.scrollTo(y, { immediate: true, force: true })
    const open = route.name === "demo" ? LAST : 0
    setWorld({ view: { kind: "story", progress: open, chapter: open } })
    ScrollTrigger.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new route moves the page, not a new Lenis instance
  }, [route.name])

  const at = (i: number) => (chapter > i ? 1 : chapter < i ? 0 : (world.view.kind === "story" && world.view.progress < i ? 0 : step))
  const stepOf = (i: number, bounds: number[]) => bounds.filter((b) => at(i) >= b).length

  return (
    <div ref={root} data-tone={LIT[chapter] ? "light" : "dark"} className="story text-foreground">
      <div className="story-haze" aria-hidden />
      <SiteHeader route={route} />
      <ChapterRail chapter={chapter} onGo={goTo} />
      <main>
        <Chapter index={0} side="left" className="h-[170svh]">
          <Painted as="h1" hold={loading} text={OPENING.title} className="max-w-[12ch] text-[clamp(2.35rem,4.7vw,5.2rem)]" />
          <p className="max-w-[46ch] text-lg text-pretty">{OPENING.lead}</p>
          <div className={cn("flex flex-wrap items-center gap-3", loading && "invisible")}>
            <a href={href({ name: "demo" })} className={buttonVariants({ size: "xl" })}>
              <PlayIcon data-icon="inline-start" />
              Watch it work
            </a>
            <button type="button" onClick={() => goTo(1)} className={buttonVariants({ variant: "outline", size: "xl" })}>
              See the story
              <ChevronDownIcon data-icon="inline-end" />
            </button>
          </div>
          <SyntheticStamp className={cn("self-start", loading && "invisible")} />
          {!gone && createPortal(<Loading />, document.body)}
        </Chapter>

        <Chapter index={1} side="right" className="h-[260svh]">
          <Painted text={PROBLEM.title} className={H2} />
          {PROBLEM.body.map((p) => (
            <p key={p} className="max-w-[50ch] text-lg text-pretty">
              {p}
            </p>
          ))}
        </Chapter>

        <Chapter index={2} side="left" className="h-[520svh]">
          <Painted text={INVESTIGATORS.title} className={H2} />
          <p className="max-w-[46ch] text-lg">{INVESTIGATORS.lead}</p>
          <Steps items={INVESTIGATORS.steps} active={stepOf(2, [0.2, 0.4, 0.6])} tone="agent" onGo={(i) => goTo(2, [0.1, 0.3, 0.5, 0.7][i])} />
        </Chapter>

        <Chapter index={3} side="right" className="h-[270svh]">
          <Painted text={PERSON.title} className={H2} />
          <Steps items={PERSON.steps} active={stepOf(3, [0.15, 0.3])} tone="wait" onGo={(i) => goTo(3, [0.06, 0.22, 0.36][i])} />
        </Chapter>

        <Chapter index={4} side="left" className="h-[460svh]">
          <Painted text={DECISIONS.title} className={H2} />
          <Cards items={DECISIONS.steps} active={stepOf(4, [0.15, 0.35, 0.55])} onGo={(i) => goTo(4, [0.06, 0.28, 0.45, 0.69][i])} />
        </Chapter>

        <Chapter index={5} side="left" className="h-[300svh]" slim>
          <Painted text={NUMBERS.title} className={H2} />
          <Numbers />
        </Chapter>

        <Chapter index={6} side="right" className="h-[290svh]">
          <Painted text={LESSONS.title} className={H2} />
          <Steps items={LESSONS.steps} active={stepOf(6, [0.15, 0.3, 0.45])} onGo={(i) => goTo(6, [0.06, 0.22, 0.37, 0.55][i])} />
        </Chapter>

        <Chapter index={7} side="left" className="h-[340svh]">
          <Painted text={STACK.title} className={H2} />
          <Layers active={layer} />
        </Chapter>

        <Chapter index={8} side="left" pinned={false} className="min-h-svh">
          <Painted text={DEMO.title} className={H2} />
          <p className="max-w-[52ch] text-lg">{DEMO.lead}</p>
          <ScenarioList inPlant />
        </Chapter>
      </main>
      <footer className="relative flex flex-col gap-2 border-t border-lane bg-background px-5 py-8 text-sm text-muted-foreground md:px-10">
        <p className="text-foreground">Everything here is synthetic: the plant, the defects, the procedures and the tickets.</p>
        <p>
          Car model, modified, under{" "}
          <a className="underline underline-offset-4" href="https://creativecommons.org/licenses/by/4.0/">
            CC BY 4.0
          </a>
          :{" "}
          {MODEL_CREDITS.map((m, i) => (
            <span key={m.url}>
              <a className="underline underline-offset-4" href={m.url}>
                {m.title}
              </a>{" "}
              by {m.author}
              {i < MODEL_CREDITS.length - 1 ? "; " : "."}
            </span>
          ))}
        </p>
      </footer>
    </div>
  )
}

const H2 = "max-w-[15ch] text-[clamp(2.1rem,4.2vw,4.1rem)]"

const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}
const still = matchMedia("(prefers-reduced-motion: reduce)")

/**
 * Hands the screen from one chapter to the next, from the scroll position alone. One chapter's text leaves and the next
 * arrives in the same screenful of scrolling (r from 0 to 1). The old text fades first and the new one after it, both
 * drifting a little instead of travelling the whole screen, so for a moment there is only the scene: that is when the
 * light and the side of the haze change. Returns the chapter the screen belongs to.
 */
function place(root: HTMLElement, tops: number[]): number {
  const vh = window.innerHeight
  const y = window.scrollY
  const sections = [...root.querySelectorAll<HTMLElement>("[data-chapter]")]
  let now = 0
  while (now < LAST && y >= tops[now + 1] - vh / 2) now++
  if (still.matches) return now
  // a phone's last chapter is longer than the screen: its haze goes up with its text
  root.style.setProperty("--lift", `${Math.max(0, y - tops[LAST]).toFixed(0)}px`)
  const haze = { left: 0, right: 0, slim: 0 }
  sections.forEach((s, i) => {
    const text = s.querySelector<HTMLElement>("[data-text]")!
    const arrive = i ? (y - (tops[i] - vh)) / vh : 1
    const leave = i < LAST ? (y - (tops[i + 1] - vh)) / vh : 0
    const seen = ease((arrive - 0.52) / 0.4) * (1 - ease(leave / 0.42))
    const drift = 0.84 * vh * (Math.min(1, Math.max(0, leave)) - (1 - Math.min(1, Math.max(0, arrive))))
    text.style.opacity = seen.toFixed(3)
    text.style.transform = drift ? `translate3d(0, ${drift.toFixed(1)}px, 0)` : ""
    text.style.pointerEvents = seen < 0.5 ? "none" : ""
    haze[s.dataset.side as keyof typeof haze] += ease((arrive - 0.35) / 0.5) * (1 - ease((leave - 0.05) / 0.55))
  })
  const el = root.querySelector<HTMLElement>(".story-haze")!
  for (const [side, v] of Object.entries(haze)) {
    const value = Math.min(1, v).toFixed(3)
    if (el.style.getPropertyValue(`--haze-${side}`) !== value) el.style.setProperty(`--haze-${side}`, value)
  }
  return now
}

/** One chapter: its text stays pinned while the camera arrives, then fades out before the next one comes. */
function Chapter(props: { index: number; side: "left" | "right"; className?: string; slim?: boolean; pinned?: boolean; children: ReactNode }) {
  const { index, side, className, slim, pinned = true, children } = props
  return (
    <section data-chapter={index} data-side={slim ? "slim" : side} data-tone={LIT[index] ? "light" : "dark"} aria-label={CHAPTERS[index]} className={cn("relative text-foreground motion-reduce:h-auto", className)}>
      <div
        className={cn(
          "chapter-panel flex min-h-svh items-end px-5 pt-[36svh] pb-8 md:px-10 lg:items-center lg:py-24 motion-reduce:static",
          pinned && "sticky top-0",
          side === "left" ? "justify-start" : "justify-end lg:pr-24",
        )}
      >
        <div data-text className={cn("flex w-full will-change-[transform,opacity] flex-col gap-5 lg:gap-6", slim ? "max-w-[37rem] lg:max-w-[29rem]" : "max-w-[37rem]")}>{children}</div>
      </div>
    </section>
  )
}

/** A list whose items open one after the other as the page scrolls, or when clicked. */
function Steps(props: { items: { title: string; body: string }[]; active: number; tone?: "agent" | "wait"; onGo: (i: number) => void }) {
  const { items, active, tone, onGo } = props
  return (
    <ol className="flex flex-col">
      {items.map((it, i) => {
        const on = i === active
        return (
          <li key={it.title} className="border-t border-lane last:border-b">
            <button
              type="button"
              onClick={() => onGo(i)}
              aria-current={on ? "step" : undefined}
              className={cn(
                "flex w-full items-center gap-3 py-3 text-left text-lg font-semibold transition-colors duration-300 md:text-xl",
                on ? (tone === "agent" ? "text-st-run" : tone === "wait" ? "text-st-wait" : "text-foreground") : "text-foreground/75 hover:text-foreground motion-reduce:text-foreground",
              )}
            >
              <span className={cn("h-2.5 rounded-full bg-current transition-[width] duration-500 ease-sweep", on ? "w-7" : "w-2.5 opacity-60")} aria-hidden />
              {it.title}
            </button>
            <div className={cn("grid transition-[grid-template-rows] duration-500 ease-sweep motion-reduce:grid-rows-[1fr]", on ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
              <div className="overflow-hidden">
                <p className="max-w-[54ch] pb-4 text-base text-pretty text-foreground/90">{it.body}</p>
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** The results over the 3D light bars, as real text and vector shapes: sharp on every screen. The world keeps them in place. */
function Results() {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    world.chart = root.current
    return () => void (world.chart = null)
  }, [])
  const values = NUMBERS.rows.flatMap((r) => [r.before, r.after])
  return createPortal(
    <div ref={root} className="results" data-tone="light" aria-hidden>
      <svg className="absolute inset-0 size-full">
        {values.map((_, i) => (
          <path key={i} className={i % 2 ? "fill-paint" : "fill-foreground/70"} />
        ))}
      </svg>
      {NUMBERS.rows.map((r, i) => (
        <p key={r.label} data-row={i} className="font-semibold">
          {r.label}
        </p>
      ))}
      {values.map((v, i) => (
        <p key={i} data-bar={i} className="flex items-center gap-[0.6em]">
          <span className={cn("result-value", i % 2 ? "text-paint" : "text-foreground/80")}>{v.text}</span>
          <span>{v.note}</span>
        </p>
      ))}
    </div>,
    document.body,
  )
}

/** The results as a table. On a wide screen with the live world the light bars show them, and this is for screen readers. */
function Numbers() {
  return (
    <figure className="flex flex-col gap-5">
      <Results />
      <table className="numbers w-full border-collapse text-left">
        <caption className="sr-only">Results before and after the improvements</caption>
        <thead>
          <tr className="grid grid-cols-2 text-sm text-muted-foreground">
            <th className="sr-only">Measure</th>
            <th className="pb-1.5 font-normal">Before</th>
            <th className="pb-1.5 font-normal">After</th>
          </tr>
        </thead>
        <tbody>
          {NUMBERS.rows.map((r) => (
            <tr key={r.label} className="grid grid-cols-2 gap-x-4 border-t border-lane py-2">
              <th scope="row" className="col-span-2 font-semibold">
                {r.label}
                {r.unit && <span className="text-sm font-normal text-muted-foreground"> ({r.unit})</span>}
              </th>
              <Value {...r.before} />
              <Value {...r.after} after />
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="max-w-[46ch] text-sm text-pretty text-foreground/90 lg:text-base">{NUMBERS.caveat}</figcaption>
    </figure>
  )
}

function Value({ text, note, after }: { text: string; note: string; after?: boolean }) {
  return (
    <td className="flex flex-wrap items-baseline gap-x-2">
      <span className={cn("tabular text-xl leading-tight font-semibold", after ? "text-paint" : "text-foreground/80")}>{text}</span>
      <span className="text-xs text-foreground/80">{note}</span>
    </td>
  )
}

/**
 * The six layers. Scrolling takes them off the booth from the top down, in the order of this list; the one that is moving
 * is marked here and carries its name in the picture (the 3D world moves the names, see World.tsx).
 */
function Layers({ active }: { active: number }) {
  const names = useRef<HTMLDivElement>(null)
  useEffect(() => {
    world.tags = [...names.current!.children] as HTMLElement[]
    return () => void (world.tags = [])
  }, [])
  return (
    <>
      <dl className="flex flex-col">
        {STACK.layers.map((l, i) => (
          <div key={l.name} className="grid gap-x-6 gap-y-0.5 border-t border-lane py-2.5 sm:grid-cols-[13rem_minmax(0,1fr)]">
            <dt className={cn("flex items-center gap-3 font-semibold transition-colors duration-300", i === active && "text-paint")}>
              <span className={cn("h-2.5 shrink-0 rounded-full bg-current transition-[width] duration-500 ease-sweep motion-reduce:hidden", i === active ? "w-7" : "w-2.5 opacity-40")} aria-hidden />
              {l.name}
            </dt>
            <dd className="text-foreground/90">{l.items.join(", ")}</dd>
          </div>
        ))}
      </dl>
      {createPortal(
        <div ref={names} className="layer-names pointer-events-none fixed inset-0 z-0 overflow-hidden motion-reduce:hidden" data-tone="light" aria-hidden>
          {STACK.layers.map((l, i) => (
            <div key={l.name} data-on={i === active || undefined} className="absolute top-0 left-0 opacity-0 transition-opacity duration-300 data-on:opacity-100">
              <span className="absolute bottom-0 left-0 h-9 w-px bg-paint" />
              <span className="absolute bottom-9 -left-px rounded-full rounded-bl-none bg-paint px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-background">{l.name}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}

/** The decisions as a stack of cards: scrolling lays the next one on top, and the camera moves on to the next window. */
function Cards({ items, active, onGo }: { items: { title: string; body: string }[]; active: number; onGo: (i: number) => void }) {
  return (
    <div className="flex flex-col gap-5">
      <ol className="grid pt-7 motion-reduce:gap-4 motion-reduce:pt-0">
        {items.map((it, i) => {
          const under = active - i // how many cards lie on this one
          return (
            <li
              key={it.title}
              aria-current={under === 0 ? "step" : undefined}
              className="panel col-start-1 row-start-1 flex origin-top flex-col gap-3 p-6 transition-[transform,opacity] duration-700 ease-sweep motion-reduce:col-auto motion-reduce:row-auto motion-reduce:transform-none! motion-reduce:opacity-100! lg:p-7"
              style={{ transform: under < 0 ? "translateY(45%)" : `translateY(${under * -0.8}rem) scale(${1 - under * 0.045})`, opacity: under < 0 ? 0 : 1 }}
            >
              <h3 className="text-xl font-semibold text-balance md:text-2xl">{it.title}</h3>
              <p className="text-base text-pretty">{it.body}</p>
            </li>
          )
        })}
      </ol>
      <div className="flex motion-reduce:hidden">
        {items.map((it, i) => (
          <button key={it.title} type="button" onClick={() => onGo(i)} aria-label={it.title} aria-current={i === active ? "step" : undefined} className="group flex h-11 items-center pr-2">
            <span className={cn("h-1.5 rounded-full transition-[width,background-color] duration-500 ease-sweep", i === active ? "w-12 bg-paint" : "w-7 bg-foreground/35 group-hover:bg-foreground/60")} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  )
}

/** Chapter navigation: where you are, and a way to jump. A thin progress line on phones. */
function ChapterRail({ chapter, onGo }: { chapter: number; onGo: (i: number) => void }) {
  return (
    <>
      <nav aria-label="Chapters" className="chapter-rail fixed top-1/2 right-5 z-20 hidden -translate-y-1/2 lg:block">
        <ol className="group flex flex-col items-end before:absolute before:-inset-y-2 before:-right-2 before:-z-10 before:w-13 before:rounded-full before:bg-background/70">
          {CHAPTERS.map((name, i) => (
            <li key={name}>
              <button type="button" onClick={() => onGo(i)} aria-current={chapter === i ? "step" : undefined} className="peer/item flex h-7 items-center justify-end gap-3 text-xs">
                <span
                  className={cn(
                    "rounded-full bg-background/85 px-2.5 py-1 whitespace-nowrap transition-opacity duration-200",
                    "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
                  )}
                >
                  {i + 1}. {name}
                </span>
                <span className={cn("h-0.5 rounded-full transition-[width,background-color] duration-300 ease-sweep", chapter === i ? "w-9 bg-paint" : "w-4 bg-foreground/45")} aria-hidden />
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className="fixed inset-x-0 top-0 z-30 h-1 lg:hidden" aria-hidden>
        <div className="h-full origin-left bg-paint transition-transform duration-500 ease-sweep" style={{ transform: `scaleX(${chapter / LAST})` }} />
      </div>
    </>
  )
}
