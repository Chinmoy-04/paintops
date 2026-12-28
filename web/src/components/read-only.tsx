import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, type ReactNode } from "react"
import { api } from "@/lib/api"

/** Set by web/vercel.json. The free API sleeps when nobody visits and needs a minute to wake, so the site must know without it. */
const PUBLIC_DEMO = import.meta.env.VITE_PUBLIC_DEMO === "true"

export function useHealth() {
  return useQuery({
    queryKey: ["api-health"],
    queryFn: api.health,
    staleTime: 60_000,
    retry: 1,
    refetchInterval: (query) => (PUBLIC_DEMO && !query.state.data ? 5_000 : false),
  })
}

/** Phase 14: true in the public demo, where the API refuses every write (403). */
export function useReadOnly(): boolean {
  return useHealth().data?.read_only ?? PUBLIC_DEMO
}

/** Turns off every control inside it in the public demo (a disabled fieldset does that natively). `off`: they write nothing. */
export function WriteControls({ children, off }: { children: ReactNode; off?: boolean }) {
  const readOnly = useReadOnly() && !off
  return (
    <fieldset disabled={readOnly} className="contents">
      {children}
    </fieldset>
  )
}

export function ReadOnlyBanner() {
  const awake = useHealth().data !== undefined
  const readOnly = useReadOnly()
  if (!readOnly) return null
  if (!awake) return <Waking />
  return (
    <p role="status" className="border-b border-border bg-card px-5 py-2 text-xs text-muted-foreground lg:px-8">
      <span className="font-semibold text-foreground">Public read-only demo.</span> Look at any run, ticket or document;
      actions are turned off. A scheduled job resets the synthetic data and runs the agents again.
    </p>
  )
}

/** While the free server starts. Silent for the first moments, because an awake server answers in them. */
function Waking() {
  const qc = useQueryClient()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 2_500)
    return () => {
      clearTimeout(timer)
      // It answered: ask again for everything that failed meanwhile.
      void qc.invalidateQueries({ predicate: (query) => query.state.status === "error" })
    }
  }, [qc])
  if (!slow) return null
  return (
    <p role="status" className="border-b border-border bg-card px-5 py-2 text-xs text-muted-foreground lg:px-8">
      <span className="font-semibold text-foreground">The free server is waking up.</span> This takes about a minute, then the
      page fills by itself. The{" "}
      <a href="#/demo" className="underline underline-offset-2">
        recorded runs
      </a>{" "}
      play now.
    </p>
  )
}
