import { useQuery } from "@tanstack/react-query"
import { ActivityIcon, FactoryIcon, HouseIcon, InboxIcon, NetworkIcon, PlayIcon, SearchCheckIcon, TicketIcon, WorkflowIcon, type LucideIcon } from "lucide-react"
import { useEffect, useSyncExternalStore } from "react"
import { ModelSwitch } from "@/components/models/ModelSwitch"
import { ReadOnlyBanner, WriteControls } from "@/components/read-only"
import { NextStop } from "@/components/site/NextStop"
import { PaintPass } from "@/components/site/PaintPass"
import { SiteMenu } from "@/components/site/SiteMenu"
import { ThemePicker } from "@/components/site/ThemePicker"
import { Wordmark } from "@/components/site/Wordmark"
import { Term } from "@/components/Term"
import { buttonVariants } from "@/components/ui/button"
import { api } from "@/lib/api"
import { NAV, navName, pageTitle } from "@/lib/nav"
import { href, useRoute, type Route } from "@/lib/router"
import { cn } from "@/lib/utils"
import { Booth } from "@/pages/Booth"
import { Compare } from "@/pages/Compare"
import { ControlRoom } from "@/pages/ControlRoom"
import { Home } from "@/pages/Home"
import { Investigation, RecordedRun } from "@/pages/Investigation"
import { KnowledgeGraph } from "@/pages/KnowledgeGraph"
import { Observability } from "@/pages/Observability"
import { Retrieval } from "@/pages/Retrieval"
import { ReviewInbox } from "@/pages/ReviewInbox"
import { Tickets } from "@/pages/Tickets"
import { Workflows } from "@/pages/Workflows"
import { caseIsLit, endFlight, isPlace, onWorld, setWorld } from "@/world/store"
import { WorldLayer } from "@/world/WorldLayer"

const ICONS: Partial<Record<Route["name"], LucideIcon>> = {
  home: HouseIcon,
  demo: PlayIcon,
  control: FactoryIcon,
  review: InboxIcon,
  tickets: TicketIcon,
  workflows: WorkflowIcon,
  retrieval: SearchCheckIcon,
  graph: NetworkIcon,
  observability: ActivityIcon,
}

function Sidebar({ route }: { route: Route }) {
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 10_000 })
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api.stats().then(() => true),
    refetchInterval: 15_000,
    retry: 0,
  })
  const waiting = stats.data?.awaiting_approval ?? 0
  const current = navName(route)
  return (
    <aside className="flex shrink-0 items-center justify-between gap-4 border-b border-sidebar-border bg-sidebar px-5 py-3 md:sticky md:top-0 md:h-dvh md:w-56 md:flex-col md:items-stretch md:justify-start md:gap-6 md:border-r md:border-b-0 md:px-3 md:py-5">
      <a href={href({ name: "home" })} aria-label="PaintOps home" className="md:px-2.5">
        <Wordmark />
      </a>
      <div className="md:hidden">
        <SiteMenu route={route} trigger={<button type="button" className={buttonVariants({ variant: "outline", size: "lg" })}>Menu</button>} />
      </div>
      <nav aria-label="Main" className="hidden flex-col gap-5 overflow-y-auto md:flex">
        {NAV.map(({ group, items }) => (
          <div key={group} className="flex flex-col gap-0.5">
            <h2 className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">{group}</h2>
            {items.map(({ route: r, label }) => {
              const active = current === r.name
              const Icon = ICONS[r.name]!
              return (
                <a
                  key={r.name}
                  href={href(r)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors duration-150",
                    active ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                  )}
                >
                  <Icon className={cn("size-4", active && "text-paint")} aria-hidden />
                  <span>{label}</span>
                  {r.name === "review" && waiting > 0 && (
                    <span className="tabular ml-auto rounded-full bg-primary px-2 text-xs font-semibold text-primary-foreground" aria-label={`${waiting} waiting`}>
                      {waiting}
                    </span>
                  )}
                </a>
              )
            })}
          </div>
        ))}
      </nav>
      <div className="mt-auto hidden flex-col gap-1 px-2.5 text-xs text-muted-foreground md:flex">
        <div className="mb-2 border-b border-sidebar-border pb-3">
          <ThemePicker compact />
        </div>
        <span className="flex items-center gap-1.5">
          <span className={cn("size-1.5 rounded-full", health.isError ? "bg-st-fail" : health.data ? "bg-st-ok" : "bg-st-idle")} aria-hidden />
          {health.isError ? "API unreachable" : health.data ? "API connected" : "Checking API"}
        </span>
        <WriteControls><ModelSwitch /></WriteControls>
        <span>
          <Term id="synthetic">Synthetic</Term> plant data only.
        </span>
      </div>
    </aside>
  )
}

export function App() {
  const route = useRoute()
  const story = route.name === "home" || route.name === "demo"
  useEffect(() => {
    const place = route.name === "recorded" ? "investigation" : route.name
    if (place !== "booth") endFlight()
    if (isPlace(place)) setWorld({ view: { kind: "place", place }, highlight: null, dive: null })
  }, [route.name])
  useEffect(() => void (document.title = pageTitle(route)), [route])
  const tone = useTone(route.name)
  return (
    <>
      <WorldLayer work={!story} tone={tone} />
      <PaintPass pass={route.name} />
      {story ? <Home route={route} /> : <WorkPage key={route.name} route={route} tone={tone} />}
    </>
  )
}

/** Pages about everyday production are daylit; pages that look inside the agents are dark, like the X-ray they show. */
const toneOf = (page: Route["name"]) => (page === "workflows" || page === "graph" ? "dark" : "light")
/** An investigation is dark while its agents work or wait for a person, and daylit once it is decided. */
function useTone(page: Route["name"]) {
  const lit = useSyncExternalStore(onWorld, caseIsLit)
  return page === "investigation" || page === "recorded" ? (lit ? "light" : "dark") : toneOf(page)
}

/** Every page except Home: the menu on the left, the page's scene behind its header, and a next stop at the end. */
function WorkPage({ route, tone }: { route: Route; tone: "light" | "dark" }) {
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" })
    const onScroll = () => document.documentElement.style.setProperty("--scrolled", String(Math.min(1, window.scrollY / 220)))
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      document.documentElement.style.removeProperty("--scrolled")
    }
  }, [])
  return (
    <div data-tone={tone} className="flex min-h-dvh flex-col text-foreground md:flex-row">
      <Sidebar route={route} />
      <main className="page-in flex min-w-0 flex-1 flex-col">
        <ReadOnlyBanner />
        {route.name === "control" && <ControlRoom />}
        {route.name === "booth" && <Booth key={route.id} id={route.id} />}
        {route.name === "investigation" && <Investigation key={route.id} id={route.id} />}
        {route.name === "recorded" && <RecordedRun key={route.scenario} scenario={route.scenario} />}
        {route.name === "review" && <ReviewInbox />}
        {route.name === "tickets" && <Tickets />}
        {route.name === "workflows" && <Workflows />}
        {route.name === "observability" && <Observability />}
        {route.name === "retrieval" && <Retrieval key={route.investigation ?? ""} investigation={route.investigation} />}
        {route.name === "graph" && <KnowledgeGraph entity={route.entity} />}
        {route.name === "compare" && <Compare key={`${route.left}/${route.right}`} left={route.left} right={route.right} />}
        <NextStop route={route} />
      </main>
    </div>
  )
}
