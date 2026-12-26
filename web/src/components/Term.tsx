import { Tooltip } from "@base-ui/react/tooltip"
import { useId, useState, type ReactNode } from "react"
import { TERMS, type TermId } from "@/content/terms"
import { cn } from "@/lib/utils"

/**
 * A technical term with its explanation: on hover, on keyboard focus, or with a tap. `beside` also writes the few plain words
 * next to it, for the first time a term appears on a page. `children` replaces the label ("humidity" inside a sentence).
 */
export function Term({ id, beside, children, className }: { id: TermId; beside?: boolean; children?: ReactNode; className?: string }) {
  const t = TERMS[id]
  const [open, setOpen] = useState(false)
  const popup = useId()
  return (
    <>
      <Tooltip.Root open={open} onOpenChange={(next, { reason }) => reason !== "trigger-press" && setOpen(next)}>
        <Tooltip.Trigger
          delay={120}
          closeOnClick={false}
          render={<span role="button" tabIndex={0} />}
          className={cn("term cursor-help rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/60", className)}
          aria-describedby={open ? popup : undefined}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
        >
          {children ?? t.label}
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner side="top" sideOffset={8} collisionPadding={12} className="z-50">
            <Tooltip.Popup id={popup} role="tooltip" className="term-popup flex w-72 max-w-[calc(100vw-1.5rem)] flex-col gap-1 rounded-lg bg-foreground px-4 py-3 text-sm text-background shadow-xl">
              <p>
                <strong className="font-semibold">{t.label}</strong>: {t.plain}
              </p>
              <p className="leading-relaxed text-pretty">{t.explain}</p>
            </Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
      {beside && <span className="font-normal opacity-85"> ({t.plain})</span>}
    </>
  )
}

/** Text with marked terms: "{humidity_pct|humidity} is rising". */
export function Explained({ text }: { text: string }) {
  return text.split(/(\{[^}]+\})/).map((part, i) => {
    const m = /^\{(\w+)\|(.+)\}$/.exec(part)
    return m ? (
      <Term key={i} id={m[1] as TermId}>
        {m[2]}
      </Term>
    ) : (
      part
    )
  })
}
