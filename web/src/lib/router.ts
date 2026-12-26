import { useEffect, useState } from "react"

// A tiny hash router: the plan's library list has no router, and a few screens with
// one parameter (an investigation id) do not need one. URLs look like #/review.

export type Route =
  | { name: "home" }
  | { name: "demo" }
  | { name: "control" }
  | { name: "booth"; id: string }
  | { name: "investigation"; id: string }
  /** A run saved as JSON, for when there is no API or it is read-only. */
  | { name: "recorded"; scenario: string }
  | { name: "review" }
  | { name: "tickets" }
  | { name: "workflows" }
  | { name: "observability" }
  | { name: "retrieval"; investigation?: string }
  | { name: "graph"; entity?: string }
  | { name: "compare"; left: string; right: string }

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean)
  switch (parts[0]) {
    case "demo":
      return { name: "demo" }
    case "control":
      return { name: "control" }
    case "booths":
      return /^BOOTH-0[1-9]$/.test(parts[1] ?? "") ? { name: "booth", id: parts[1] } : { name: "control" }
    case "investigations":
      return parts[1] ? { name: "investigation", id: parts[1] } : { name: "review" }
    case "recorded":
      return parts[1] ? { name: "recorded", scenario: parts[1] } : { name: "demo" }
    case "review":
      return { name: "review" }
    case "tickets":
      return { name: "tickets" }
    case "workflows":
      return { name: "workflows" }
    case "observability":
      return { name: "observability" }
    case "retrieval":
      return parts[1] ? { name: "retrieval", investigation: parts[1] } : { name: "retrieval" }
    case "graph":
      return parts[1] ? { name: "graph", entity: decodeURIComponent(parts[1]) } : { name: "graph" }
    case "compare":
      return parts[1] && parts[2] ? { name: "compare", left: parts[1], right: parts[2] } : { name: "review" }
    default:
      return { name: "home" }
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case "investigation":
      return `#/investigations/${route.id}`
    case "booth":
      return `#/booths/${route.id}`
    case "recorded":
      return `#/recorded/${route.scenario}`
    case "home":
      return "#/"
    case "retrieval":
      return route.investigation ? `#/retrieval/${route.investigation}` : "#/retrieval"
    case "graph":
      return route.entity ? `#/graph/${encodeURIComponent(route.entity)}` : "#/graph"
    case "compare":
      return `#/compare/${route.left}/${route.right}`
    default:
      return `#/${route.name}`
  }
}

export function navigate(route: Route) {
  window.location.hash = href(route)
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash))
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return route
}
