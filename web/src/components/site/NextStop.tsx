import { ArrowRightIcon } from "lucide-react"
import { NEXT_STOP } from "@/lib/nav"
import { href, type Route } from "@/lib/router"

/** The ending every page shares: one suggested next page. */
export function NextStop({ route }: { route: Route }) {
  if (route.name === "home" || route.name === "demo") return null
  const next = NEXT_STOP[route.name]
  return (
    <a href={href(next.route)} className="next-stop group mx-5 mt-10 mb-8 flex items-center justify-between gap-6 rounded-lg px-6 py-5 lg:mx-8">
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-sm">Next stop: {next.why}</span>
        <span className="display text-2xl md:text-3xl">{next.label}</span>
      </span>
      <ArrowRightIcon className="size-7 shrink-0 transition-transform duration-500 ease-sweep group-hover:translate-x-2" aria-hidden />
    </a>
  )
}
