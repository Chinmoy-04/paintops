import { useId } from "react"
import { LOOKS, setLook, useLook } from "@/lib/look"
import { cn } from "@/lib/utils"

/** The theme as a set of paint chips: with names in the menu, `compact` in the sidebar. */
export function ThemePicker({ compact }: { compact?: boolean }) {
  const look = useLook()
  const group = useId()
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={compact ? "pb-1.5" : "pb-3 text-sm font-medium text-foreground/85"}>Theme{compact && `: ${LOOKS.find(([id]) => id === look)![1]}`}</legend>
      <div className={cn("flex flex-wrap", compact ? "-ml-1" : "gap-2")}>
        {LOOKS.map(([id, name]) => (
          <label
            key={id}
            title={compact ? name : undefined}
            className={cn(
              "flex cursor-pointer items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-current",
              compact ? "p-1" : "min-h-11 gap-2.5 border border-foreground/40 py-1.5 pr-4 pl-2 text-sm font-medium transition-colors hover:border-foreground has-checked:border-foreground has-checked:bg-foreground has-checked:text-background",
            )}
          >
            <input type="radio" name={group} value={id} checked={look === id} onChange={() => setLook(id)} aria-label={name} className="sr-only" />
            <span
              data-look={id}
              className={cn("look-chip rounded-full", compact ? "size-5" : "size-7", compact && look === id && "ring-2 ring-foreground ring-offset-2 ring-offset-sidebar")}
              aria-hidden
            />
            {!compact && name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
