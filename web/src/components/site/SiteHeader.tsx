import { AnimatePresence, motion } from "motion/react"
import { useEffect, useState } from "react"
import { buttonVariants } from "@/components/ui/button"
import { href, type Route } from "@/lib/router"
import { cn } from "@/lib/utils"
import { Magnetic } from "./Magnetic"
import { SiteMenu } from "./SiteMenu"
import { Wordmark } from "./Wordmark"

/** Home's header. After the first screen it shrinks to one round button that opens the menu. */
export function SiteHeader({ route }: { route: Route }) {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 240)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])
  return (
    <>
      <header className="site-header absolute inset-x-0 top-0 z-30 flex h-20 items-center justify-between gap-4 px-5 md:h-24 md:px-10">
        <a href={href({ name: "home" })} aria-label="PaintOps home">
          <Wordmark />
        </a>
        <div className="flex items-center gap-2">
          <a href={href({ name: "control" })} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "hidden sm:inline-flex")}>
            Control room
          </a>
          <SiteMenu route={route} trigger={<button type="button" className={buttonVariants({ variant: "outline", size: "lg" })}>Menu</button>} />
        </div>
      </header>
      <AnimatePresence>
        {scrolled && (
          <motion.div
            className="fixed top-4 right-4 z-40 md:top-7 md:right-8"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          >
            <Magnetic strength={0.4}>
              <SiteMenu
                route={route}
                trigger={
                  <button
                    type="button"
                    aria-label="Open menu"
                    className="group flex size-14 items-center justify-center rounded-full bg-foreground text-background md:size-16"
                  >
                    <span className="flex w-6 flex-col gap-1.5" aria-hidden>
                      <span className="h-0.5 w-full rounded-full bg-current transition-transform duration-500 ease-sweep group-hover:scale-x-75" />
                      <span className="h-0.5 w-full rounded-full bg-current transition-transform duration-500 ease-sweep group-hover:scale-x-50" />
                    </span>
                  </button>
                }
              />
            </Magnetic>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
