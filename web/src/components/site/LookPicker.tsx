import { cn } from "@/lib/utils"

const LOOKS = [
  ["petrol", "Petrol and copper"],
  ["gulf", "Sky blue"],
  ["cobalt", "Cobalt"],
  ["graphite", "Graphite and orange"],
  ["sand", "Sand"],
  ["copper", "Copper"],
  ["racing", "Racing green"],
  ["titanium", "Titanium"],
  ["red", "Signal red"],
] as const

/** Temporary: switches between the colour options while one is being chosen. Shown only with ?look= in the address. */
export function LookPicker() {
  const params = new URLSearchParams(window.location.search)
  const current = params.get("look")
  if (!current) return null
  return (
    <nav aria-label="Colour options" className="fixed inset-x-0 bottom-4 z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] gap-1 overflow-x-auto rounded-full border bg-popover p-1 text-sm">
      {LOOKS.map(([id, name]) => {
        params.set("look", id)
        return (
          <a
            key={id}
            href={`?${params}${window.location.hash}`}
            onClick={(e) => (e.currentTarget.hash = window.location.hash)}
            aria-current={current === id || undefined}
            className={cn("rounded-full px-3 py-1.5 whitespace-nowrap", current === id ? "bg-foreground text-background" : "hover:bg-accent")}
          >
            {name}
          </a>
        )
      })}
    </nav>
  )
}
