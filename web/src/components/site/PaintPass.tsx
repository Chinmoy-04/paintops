/** The page transition: one pass of the signature paint. A new `pass` key plays it once. */
export function PaintPass({ pass }: { pass: string }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
      <div key={pass} className="paint-pass absolute -inset-y-8 inset-x-0" />
    </div>
  )
}
