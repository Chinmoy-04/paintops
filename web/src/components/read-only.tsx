import { useQuery } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { api } from "@/lib/api"

/** Phase 14: true in the public demo, where the API refuses every write (403). */
export function useReadOnly(): boolean {
  const health = useQuery({ queryKey: ["api-health"], queryFn: api.health, staleTime: 60_000, retry: 1 })
  return health.data?.read_only ?? false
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
  if (!useReadOnly()) return null
  return (
    <p role="status" className="border-b border-border bg-card px-5 py-2 text-xs text-muted-foreground lg:px-8">
      <span className="font-semibold text-foreground">Public read-only demo.</span> Look at any run, ticket or document;
      actions are turned off. A scheduled job resets the synthetic data and runs the agents again.
    </p>
  )
}
