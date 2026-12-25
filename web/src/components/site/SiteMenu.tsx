import { Dialog } from "@base-ui/react/dialog"
import { useLenis } from "lenis/react"
import { XIcon } from "lucide-react"
import { useEffect, useState, type ReactElement } from "react"
import { NAV, navName } from "@/lib/nav"
import { href, type Route } from "@/lib/router"
import { cn } from "@/lib/utils"
import { ThemePicker } from "./ThemePicker"
import { Wordmark } from "./Wordmark"

/** The full-screen menu: a circle of paint that opens from its button. Used by Home, and by every page on a phone. */
export function SiteMenu({ route, trigger }: { route: Route; trigger: ReactElement }) {
  const [open, setOpen] = useState(false)
  const lenis = useLenis()
  useEffect(() => {
    if (open) lenis?.stop()
    else lenis?.start()
  }, [open, lenis])
  const current = navName(route)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger render={trigger} />
      <Dialog.Portal>
        <Dialog.Popup className="site-menu fixed inset-0 z-50 flex flex-col overflow-y-auto text-foreground outline-none" data-lenis-prevent>
          <div className="flex h-20 shrink-0 items-center justify-between px-5 md:h-24 md:px-10">
            <Wordmark />
            <Dialog.Close className="inline-flex h-11 items-center gap-2 rounded-full border border-foreground/40 px-5 text-sm font-medium transition-colors hover:bg-foreground hover:text-background">
              Close
              <XIcon className="size-4" aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <nav aria-label="Menu" className="grid flex-1 content-center gap-x-10 gap-y-8 px-5 py-8 md:grid-cols-3 md:px-10">
            {NAV.map(({ group, items }) => (
              <div key={group} className="flex flex-col gap-3">
                <h2 className="text-sm font-medium text-foreground/85">{group}</h2>
                <ul className="flex flex-col gap-1">
                  {items.map(({ route: r, label }) => (
                    <li key={r.name}>
                      <a
                        href={href(r)}
                        onClick={() => setOpen(false)}
                        aria-current={current === r.name ? "page" : undefined}
                        className={cn(
                          "display inline-block py-1 text-[clamp(1.6rem,2.7vw,2.6rem)] underline-offset-8 transition-transform duration-300 ease-sweep hover:translate-x-2",
                          current === r.name && "underline decoration-2",
                        )}
                      >
                        {label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <div className="px-5 pb-6 md:px-10">
            <ThemePicker />
          </div>
          <p className="px-5 pb-8 text-sm text-foreground/85 md:px-10">Everything here runs on a synthetic plant. No real equipment is touched.</p>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
