import { useGSAP } from "@gsap/react"
import gsap from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { ReactLenis, useLenis, type LenisRef } from "lenis/react"
import { ArrowRightIcon, ChevronDownIcon, PlayIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { ScenarioList } from "@/components/demo/ScenarioList"
import { Painted } from "@/components/site/Painted"
import { SiteHeader } from "@/components/site/SiteHeader"
import { SyntheticStamp } from "@/components/status"
import { buttonVariants } from "@/components/ui/button"
import { DECISIONS, DEMO, INVESTIGATORS, LESSONS, MODEL_CREDITS, NUMBERS, OPENING, PERSON, PROBLEM, STACK } from "@/content/story"
import { href, type Route } from "@/lib/router"
import { cn } from "@/lib/utils"
import { CHAPTERS, LAST, LIT, progressAt } from "@/world/stations"
import { setDay, setWorld, world } from "@/world/store"

gsap.registerPlugin(ScrollTrigger)

// After a reload the browser puts the reader back where they were; only later visits open at the top.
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
  const lenis = useLenis(ScrollTrigger.update)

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

  const goTo = (i: number, fraction = 0.02, immediate = false) => {
    const t = tops.current
    if (!t.length) return
    const y = t[i] + (i < LAST ? (t[i + 1] - t[i]) * fraction : 0)
    if (lenis && !immediate) lenis.scrollTo(y, { duration: 1.4 })
    else window.scrollTo({ top: y, behavior: "instant" })
  }

  // The route chooses where the page opens; after that the reader scrolls freely.
  useLayoutEffect(() => {
    if (!navigated && route.name === "home") return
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
          <Painted as="h1" text={OPENING.title} className="max-w-[12ch] text-[clamp(2.35rem,4.7vw,5.2rem)]" />
          <p className="max-w-[46ch] text-lg text-pretty">{OPENING.lead}</p>
          <div className="flex flex-wrap items-center gap-3">
            <a href={href({ name: "demo" })} className={buttonVariants({ size: "xl" })}>
              <PlayIcon data-icon="inline-start" />
              Watch it work
            </a>
            <button type="button" onClick={() => goTo(1)} className={buttonVariants({ variant: "outline", size: "xl" })}>
              See the story
              <ChevronDownIcon data-icon="inline-end" />
            </button>
          </div>
          <SyntheticStamp className="self-start" />
        </Chapter>

        <Chapter index={1} side="right" className="h-[190svh]">
          <Painted text={PROBLEM.title} className={H2} />
          {PROBLEM.body.map((p) => (
            <p key={p} className="max-w-[50ch] text-lg text-pretty">
              {p}
            </p>
          ))}
        </Chapter>

        <Chapter index={2} side="left" className="h-[420svh]">
          <Painted text={INVESTIGATORS.title} className={H2} />
          <p className="max-w-[46ch] text-lg">{INVESTIGATORS.lead}</p>
          <Steps items={INVESTIGATORS.steps} active={stepOf(2, [0.2, 0.4, 0.55])} tone="agent" onGo={(i) => goTo(2, [0.1, 0.3, 0.47, 0.64][i])} />
        </Chapter>

        <Chapter index={3} side="right" className="h-[270svh]">
          <Painted text={PERSON.title} className={H2} />
          <Steps items={PERSON.steps} active={stepOf(3, [0.15, 0.3])} tone="wait" onGo={(i) => goTo(3, [0.06, 0.22, 0.36][i])} />
        </Chapter>

        <Chapter index={4} side="left" className="h-[300svh]">
          <Painted text={DECISIONS.title} className={H2} />
          <Steps items={DECISIONS.steps} active={stepOf(4, [0.15, 0.3, 0.45])} onGo={(i) => goTo(4, [0.06, 0.22, 0.37, 0.55][i])} />
        </Chapter>

        <Chapter index={5} side="left" className="h-[200svh]" wide>
          <Painted text={NUMBERS.title} className={H2} />
          <Numbers lit={chapter >= 5} />
        </Chapter>

        <Chapter index={6} side="right" className="h-[290svh]">
          <Painted text={LESSONS.title} className={H2} />
          <Steps items={LESSONS.steps} active={stepOf(6, [0.15, 0.3, 0.45])} onGo={(i) => goTo(6, [0.06, 0.22, 0.37, 0.55][i])} />
        </Chapter>

        <Chapter index={7} side="left" className="h-[200svh]">
          <Painted text={STACK.title} className={H2} />
          <dl className="flex flex-col">
            {STACK.layers.map((l) => (
              <div key={l.name} className="grid gap-x-6 gap-y-0.5 border-t border-lane py-2.5 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <dt className="font-semibold">{l.name}</dt>
                <dd className="text-foreground/90">{l.items.join(", ")}</dd>
              </div>
            ))}
          </dl>
        </Chapter>

        <Chapter index={8} side="left" pinned={false} className="min-h-svh">
          <Painted text={DEMO.title} className={H2} />
          <p className="max-w-[52ch] text-lg">{DEMO.lead}</p>
          <ScenarioList />
          <p className="text-sm">
            Or go straight to the{" "}
            <a href={href({ name: "control" })} className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
              control room
              <ArrowRightIcon className="size-4" aria-hidden />
            </a>
          </p>
        </Chapter>
      </main>
      <footer className="relative flex flex-col gap-2 border-t border-lane bg-background px-5 py-8 text-sm text-muted-foreground md:px-10">
        <p className="text-foreground">Everything here is synthetic: the plant, the defects, the procedures and the tickets.</p>
        <p>
          3D models, modified, under{" "}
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
  const haze = { left: 0, right: 0, wide: 0 }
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
function Chapter(props: { index: number; side: "left" | "right"; className?: string; wide?: boolean; pinned?: boolean; children: ReactNode }) {
  const { index, side, className, wide, pinned = true, children } = props
  return (
    <section data-chapter={index} data-side={wide ? "wide" : side} data-tone={LIT[index] ? "light" : "dark"} aria-label={CHAPTERS[index]} className={cn("relative text-foreground motion-reduce:h-auto", className)}>
      <div
        className={cn(
          "chapter-panel flex min-h-svh items-end px-5 pt-[36svh] pb-8 md:px-10 lg:items-center lg:py-24 motion-reduce:static",
          pinned && "sticky top-0",
          side === "left" ? "justify-start" : "justify-end lg:pr-24",
        )}
      >
        <div data-text className={cn("flex w-full will-change-[transform,opacity] flex-col gap-5 lg:gap-6", wide ? "max-w-[46rem]" : "max-w-[37rem]")}>{children}</div>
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

/** Before and after, as pairs of light bars that switch on. */
function Numbers({ lit }: { lit: boolean }) {
  return (
    <figure className="flex flex-col gap-5">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Results before and after the improvements</caption>
        <thead className="sr-only">
          <tr>
            <th>Measure</th>
            <th>Before</th>
            <th>After</th>
          </tr>
        </thead>
        <tbody>
          {NUMBERS.rows.map((r) => (
            <tr key={r.label} className="grid gap-x-5 gap-y-1.5 border-t border-lane py-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
              <th scope="row" className="font-semibold">
                {r.label}
                {r.unit && <span className="block text-sm font-normal text-muted-foreground">{r.unit}</span>}
              </th>
              <td className="contents">
                <Bar {...r.before} lit={lit} />
              </td>
              <td className="contents">
                <Bar {...r.after} lit={lit} after />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="max-w-[64ch] text-sm text-pretty text-foreground/90">{NUMBERS.caveat}</figcaption>
    </figure>
  )
}

function Bar({ text, share, note, lit, after }: { text: string; share: number; note: string; lit: boolean; after?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-3 sm:col-start-2">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="h-2.5 rounded-full bg-foreground/10">
          <div
            className={cn("h-full origin-left rounded-full transition-transform duration-1000 ease-sweep motion-reduce:transition-none", after ? "bg-paint delay-200" : "bg-foreground/55")}
            style={{ width: `${share * 100}%`, transform: `scaleX(${lit ? 1 : 0})` }}
          />
        </div>
        <span className="text-xs text-foreground/80">{note}</span>
      </div>
      <span className={cn("tabular self-start text-right text-2xl leading-none font-semibold", after ? "text-paint" : "text-foreground/80")}>{text}</span>
    </div>
  )
}

/** Chapter navigation: where you are, and a way to jump. A thin progress line on phones. */
function ChapterRail({ chapter, onGo }: { chapter: number; onGo: (i: number) => void }) {
  return (
    <>
      <nav aria-label="Chapters" className="fixed top-1/2 right-5 z-20 hidden -translate-y-1/2 lg:block">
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
