import { useQuery } from "@tanstack/react-query"
import { ActivityIcon, FactoryIcon, InboxIcon, NetworkIcon, SearchCheckIcon, TicketIcon, WorkflowIcon, type LucideIcon } from "lucide-react"
import { ModelSwitch } from "@/components/models/ModelSwitch"
import { ReadOnlyBanner, WriteControls } from "@/components/read-only"
import { api } from "@/lib/api"
import { href, useRoute, type Route } from "@/lib/router"
import { cn } from "@/lib/utils"
import { Compare } from "@/pages/Compare"
import { ControlRoom } from "@/pages/ControlRoom"
import { Investigation } from "@/pages/Investigation"
import { KnowledgeGraph } from "@/pages/KnowledgeGraph"
import { Observability } from "@/pages/Observability"
import { Retrieval } from "@/pages/Retrieval"
import { ReviewInbox } from "@/pages/ReviewInbox"
import { Tickets } from "@/pages/Tickets"
import { Workflows } from "@/pages/Workflows"

const NAV: { route: Route; label: string; icon: LucideIcon }[] = [
  { route: { name: "control" }, label: "Control room", icon: FactoryIcon },
  { route: { name: "review" }, label: "Review inbox", icon: InboxIcon },
  { route: { name: "tickets" }, label: "Tickets", icon: TicketIcon },
  { route: { name: "workflows" }, label: "Workflows", icon: WorkflowIcon },
  { route: { name: "observability" }, label: "Observability", icon: ActivityIcon },
  { route: { name: "retrieval" }, label: "Retrieval", icon: SearchCheckIcon },
  { route: { name: "graph" }, label: "Knowledge graph", icon: NetworkIcon },
]

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
      <path d="M4 4h10v4H8v6H4zM28 28H18v-4h6v-6h4z" fill="var(--st-wait)" />
    </svg>
  )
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
  const current = route.name === "investigation" || route.name === "compare" ? "review" : route.name
  return (
    <aside className="flex shrink-0 flex-col gap-4 border-b border-sidebar-border bg-sidebar px-3 py-3 md:sticky md:top-0 md:h-dvh md:w-56 md:border-r md:border-b-0 md:py-5">
      <a href="#/" className="flex items-center gap-2 px-2">
        <Mark />
        <span className="text-base font-semibold tracking-tight">PaintOps</span>
      </a>
      <nav aria-label="Main" className="flex gap-1 overflow-x-auto md:flex-col">
        {NAV.map(({ route: r, label, icon: Icon }) => {
          const active = current === r.name
          return (
            <a
              key={r.name}
              href={href(r)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-9 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-sm transition-colors duration-150",
                active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
              )}
            >
              <Icon className={cn("size-4", active && "text-st-wait")} aria-hidden />
              <span>{label}</span>
              {r.name === "review" && waiting > 0 && (
                <span className="tabular ml-auto rounded-sm bg-st-wait px-1.5 text-xs font-semibold text-primary-foreground" aria-label={`${waiting} waiting`}>
                  {waiting}
                </span>
              )}
            </a>
          )
        })}
      </nav>
      <div className="mt-auto hidden flex-col gap-1 px-2 text-xs text-muted-foreground md:flex">
        <span className="flex items-center gap-1.5">
          <span className={cn("size-1.5 rounded-full", health.isError ? "bg-st-fail" : health.data ? "bg-st-ok" : "bg-st-idle")} aria-hidden />
          {health.isError ? "API unreachable" : health.data ? "API connected" : "Checking API"}
        </span>
        <WriteControls><ModelSwitch /></WriteControls>
        <span>Synthetic plant data only.</span>
      </div>
    </aside>
  )
}

export function App() {
  const route = useRoute()
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <Sidebar route={route} />
      <main className="min-w-0 flex-1">
        <ReadOnlyBanner />
        {route.name === "control" && <ControlRoom />}
        {route.name === "investigation" && <Investigation key={route.id} id={route.id} />}
        {route.name === "review" && <ReviewInbox />}
        {route.name === "tickets" && <Tickets />}
        {route.name === "workflows" && <Workflows />}
        {route.name === "observability" && <Observability />}
        {route.name === "retrieval" && <Retrieval key={route.investigation ?? ""} investigation={route.investigation} />}
        {route.name === "graph" && <KnowledgeGraph entity={route.entity} />}
        {route.name === "compare" && <Compare key={`${route.left}/${route.right}`} left={route.left} right={route.right} />}
      </main>
    </div>
  )
}
