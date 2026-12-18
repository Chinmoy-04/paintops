import { useEffect, useState } from "react"

// A tiny hash router: the plan's library list has no router, and six screens with
// one parameter (an investigation id) do not need one. URLs look like #/review.

export type Route =
  | { name: "control" }
  | { name: "investigation"; id: string }
  | { name: "review" }
  | { name: "tickets" }
  | { name: "workflows" }
  | { name: "observability" }

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean)
  switch (parts[0]) {
    case "investigations":
      return parts[1] ? { name: "investigation", id: parts[1] } : { name: "review" }
    case "review":
      return { name: "review" }
    case "tickets":
      return { name: "tickets" }
    case "workflows":
      return { name: "workflows" }
    case "observability":
      return { name: "observability" }
    default:
      return { name: "control" }
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case "investigation":
      return `#/investigations/${route.id}`
    case "control":
      return "#/"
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
