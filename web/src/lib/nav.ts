import { boothName } from "./plant.ts"
import type { Route } from "./router"

/** The menu's three groups, in the order of the path through the app. */
export const NAV: { group: string; items: { route: Route; label: string }[] }[] = [
  { group: "Story", items: [{ route: { name: "home" }, label: "Home" }, { route: { name: "demo" }, label: "Demo" }] },
  {
    group: "Work",
    items: [
      { route: { name: "control" }, label: "Control room" },
      { route: { name: "review" }, label: "Review inbox" },
      { route: { name: "tickets" }, label: "Tickets" },
    ],
  },
  {
    group: "Under the hood",
    items: [
      { route: { name: "workflows" }, label: "Workflows" },
      { route: { name: "retrieval" }, label: "Retrieval" },
      { route: { name: "graph" }, label: "Knowledge graph" },
      { route: { name: "observability" }, label: "Observability" },
    ],
  },
]

/** Pages without a menu entry of their own light up the one they belong to. */
export const navName = (route: Route) => (route.name === "investigation" || route.name === "compare" ? "review" : route.name === "recorded" ? "demo" : route.name === "booth" ? "control" : route.name)

/** What the browser's tab, history and bookmarks call each page. */
export const pageTitle = (route: Route) => {
  if (route.name === "home") return "PaintOps: agents that investigate, a person who decides"
  const name = { booth: "id" in route ? boothName(route.id) : "Booth", investigation: "Investigation", recorded: "Recorded run", compare: "Compare runs" }[route.name as string] ?? NAV.flatMap((g) => g.items).find((i) => i.route.name === route.name)!.label
  return `${name} | PaintOps`
}

/**
 * "Next stop": Home, Demo, live investigation, review, ticket, how it searched, knowledge graph, observability,
 * control room. A suggestion at the end of every page; the menu always works.
 */
export const NEXT_STOP: Record<Exclude<Route["name"], "home" | "demo">, { route: Route; label: string; why: string }> = {
  control: { route: { name: "demo" }, label: "Demo", why: "Start a run and watch the agents work." },
  booth: { route: { name: "review" }, label: "Review inbox", why: "Drafted tickets wait there for a person." },
  investigation: { route: { name: "review" }, label: "Review inbox", why: "Drafted tickets wait there for a person." },
  recorded: { route: { name: "workflows" }, label: "Workflows", why: "The same steps as one drawing, with every possible path." },
  review: { route: { name: "tickets" }, label: "Tickets", why: "What an approval creates." },
  tickets: { route: { name: "retrieval" }, label: "Retrieval", why: "How the agents found the procedures a ticket cites." },
  retrieval: { route: { name: "graph" }, label: "Knowledge graph", why: "Has it happened before? How the agents find out." },
  graph: { route: { name: "observability" }, label: "Observability", why: "What each run cost in time and tokens." },
  observability: { route: { name: "control" }, label: "Control room", why: "The whole plant, live." },
  workflows: { route: { name: "retrieval" }, label: "Retrieval", why: "What one agent's search does, stage by stage." },
  compare: { route: { name: "workflows" }, label: "Workflows", why: "The graph both runs walked through." },
}
