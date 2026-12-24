import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PlayIcon } from "lucide-react"
import { ErrorNote } from "@/components/page"
import { WriteControls } from "@/components/read-only"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { SCENARIOS } from "@/content/story"
import { api } from "@/lib/api"
import { navigate } from "@/lib/router"
import { cn } from "@/lib/utils"
import { setWorld } from "@/world/store"

/** The demo scenarios, on Home and in the control room. Pointing at one lights its booth in the 3D plant. */
export function ScenarioList({ className }: { className?: string }) {
  const qc = useQueryClient()
  const health = useQuery({ queryKey: ["api-health"], queryFn: api.health, staleTime: 60_000, retry: 1 })
  const run = useMutation({
    mutationFn: api.runScenario,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["stats"] })
      setWorld({ highlight: null })
      navigate({ name: "investigation", id: res.investigation_id })
    },
  })
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {health.isError && (
        <p role="status" className="panel px-4 py-3 text-sm">
          The PaintOps API is not running, so a scenario cannot start. Start it with <code className="font-mono text-xs">docker compose up</code> and reload this page.
        </p>
      )}
      {health.data?.read_only && (
        <p role="status" className="panel px-4 py-3 text-sm">
          This public demo is read-only. Open the <a className="underline underline-offset-4" href="#/control">control room</a> to look at runs that already happened.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {SCENARIOS.map((s) => {
          const pending = run.isPending && run.variables === s.name
          return (
            <li
              key={s.name}
              className="panel grid gap-3 p-4 transition-colors duration-200 hover:border-paint/60 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              onPointerEnter={() => setWorld({ highlight: s.booth })}
              onPointerLeave={() => setWorld({ highlight: null })}
              onFocus={() => setWorld({ highlight: s.booth })}
              onBlur={() => setWorld({ highlight: null })}
            >
              <div className="flex min-w-0 flex-col gap-1">
                <h3 className="font-semibold">{s.title}</h3>
                <p className="max-w-[62ch] text-sm text-muted-foreground">{s.story}</p>
                <p className="text-xs">
                  <span className="text-muted-foreground">Expected: </span>
                  {s.expect}
                </p>
              </div>
              <WriteControls>
                <Button size="lg" onClick={() => run.mutate(s.name)} disabled={run.isPending} aria-label={`Run scenario: ${s.title}`}>
                  {pending ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
                  {pending ? "Starting" : "Run scenario"}
                </Button>
              </WriteControls>
            </li>
          )
        })}
      </ul>
      {run.isError && <ErrorNote error={run.error} />}
    </div>
  )
}
