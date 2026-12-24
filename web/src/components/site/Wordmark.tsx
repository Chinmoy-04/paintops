import { cn } from "@/lib/utils"

/** The name in the display face, with one drop of the signature paint. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("display inline-flex items-center gap-2 text-xl tracking-[-0.03em]", className)}>
      <svg viewBox="0 0 24 24" className="size-[1.05em]" aria-hidden>
        <defs>
          <linearGradient id="mark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--paint-face)" />
            <stop offset="1" stopColor="var(--paint-flop)" />
          </linearGradient>
        </defs>
        <path d="M12 1.5c4 5.2 7.5 8.7 7.5 13A7.5 7.5 0 0 1 4.500 14.500C4.500 10.200 8 6.700 12 1.500Z" fill="url(#mark)" />
        <path d="M8.200 14.200a4 4 0 0 0 2.600 3.900" fill="none" stroke="var(--foreground)" strokeWidth="1.600" strokeLinecap="round" opacity=".85" />
      </svg>
      PaintOps
    </span>
  )
}
