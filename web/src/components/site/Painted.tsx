import { useGSAP } from "@gsap/react"
import gsap from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { Fragment, useRef } from "react"
import { cn } from "@/lib/utils"
import { FINISH } from "@/world/loading"

gsap.registerPlugin(useGSAP, ScrollTrigger)

/**
 * A story heading. Each word is painted on from the left, one shortly after the other, when it scrolls into view.
 * `hold`: it waits for the loading screen, and then for the screen to pass. The heading keeps its full text for assistive technology and is plain text with reduced motion.
 */
export function Painted({ as: Tag = "h2", text, className, id, hold }: { as?: "h1" | "h2"; text: string; className?: string; id?: string; hold?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null)
  const held = useRef(hold)
  useGSAP(
    () => {
      if (hold) return
      // a story chapter fades in late in its arrival; paint its heading then
      const chapter = ref.current!.closest("[data-chapter]")
      const mm = gsap.matchMedia()
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          "[data-word]",
          { clipPath: "inset(-20% 100% -20% -5%)", y: "0.18em" },
          {
            clipPath: "inset(-20% -5% -20% -5%)",
            y: 0,
            duration: 0.9,
            ease: "power4.out",
            stagger: 0.06,
            delay: held.current ? FINISH + 0.45 : 0,
            scrollTrigger: { trigger: chapter ?? ref.current, start: chapter ? "top 45%" : "top 82%", once: true },
          },
        )
      })
    },
    { scope: ref, dependencies: [hold] },
  )
  return (
    <Tag ref={ref} id={id} aria-label={text} className={cn("display text-paint", className)}>
      {text.split(" ").map((w, i, all) => (
        <Fragment key={i}>
          <span aria-hidden data-word className="inline-block">
            {w}
          </span>
          {i < all.length - 1 ? " " : ""}
        </Fragment>
      ))}
    </Tag>
  )
}
