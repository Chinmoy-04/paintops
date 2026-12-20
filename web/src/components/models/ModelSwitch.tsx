import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

/** A short name for a served model: the adapter name, or the base model's last path part. */
export function modelLabel(name: string | null | undefined): string {
  if (!name) return "-"
  const plain = name.replace(/^a2a:/, "")
  if (plain === "demo_scripted") return "scripted (demo)"
  if (plain === "paintops-ft") return "fine-tuned (paintops-ft)"
  return `base (${plain.split("/").pop()})`
}

/** Phase 12: which model new runs use. Runs already started keep theirs. */
export function ModelSwitch() {
  const queryClient = useQueryClient()
  const info = useQuery({ queryKey: ["models"], queryFn: api.models, refetchInterval: 30_000, retry: 0 })
  const set = useMutation({
    mutationFn: api.setDefaultModel,
    onSuccess: (data) => queryClient.setQueryData(["models"], data),
  })
  if (!info.data) return null
  const { demo_mode, available, reachable } = info.data
  return (
    <label className="flex flex-col gap-1">
      <span>Agent model for new runs</span>
      {demo_mode ? (
        <span className="text-foreground">Scripted (demo mode)</span>
      ) : (
        <select
          value={info.data.default}
          onChange={(e) => set.mutate(e.target.value)}
          disabled={set.isPending || !reachable}
          className="h-8 rounded-sm border border-input bg-transparent px-1.5 text-xs text-foreground"
        >
          {available.map((m) => (
            <option key={m} value={m}>
              {modelLabel(m)}
            </option>
          ))}
        </select>
      )}
      {!demo_mode && !reachable && <span className="text-st-fail">Model server unreachable</span>}
      {set.isError && <span className="text-st-fail">{(set.error as Error).message}</span>}
    </label>
  )
}
