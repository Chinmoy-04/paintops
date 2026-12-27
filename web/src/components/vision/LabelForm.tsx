import { useMutation } from "@tanstack/react-query"
import { TagIcon } from "lucide-react"
import { useState } from "react"
import { ErrorNote } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"
import { words } from "@/lib/format"

/** Same order as app/schemas/event.py: "no defect" first, then the six defect types. */
export const IMAGE_LABELS = [
  "no_defect",
  "orange_peel",
  "runs_sags",
  "dust_inclusion",
  "uneven_coverage",
  "fisheye_craters",
  "color_mismatch",
]

/** The human labelling queue's answer: a label and who chose it; the run then continues. */
export function LabelForm({
  investigationId,
  suggested,
  compact = false,
  onDone,
}: {
  investigationId: string
  suggested: string | null
  compact?: boolean
  onDone: () => void | Promise<void>
}) {
  const [label, setLabel] = useState(suggested ?? "no_defect")
  const [labeller, setLabeller] = useState(() => localStorage.getItem("paintops.reviewer") ?? "")
  const save = useMutation({
    mutationFn: () => api.label(investigationId, label, labeller.trim()),
    onSuccess: async () => {
      localStorage.setItem("paintops.reviewer", labeller.trim())
      await onDone()
    },
  })
  const id = `label-${investigationId}${compact ? "-c" : ""}`
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <div className={compact ? "flex flex-col gap-1.5" : "grid gap-2 sm:grid-cols-2"}>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground" htmlFor={id}>
          Label
          <select
            id={id}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="h-8 rounded-md border border-input bg-input/20 px-2 text-sm text-foreground"
          >
            {IMAGE_LABELS.map((l) => (
              <option key={l} value={l}>
                {words(l)}
                {l === suggested ? " (model's guess)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground" htmlFor={`${id}-who`}>
          Your name
          <Input id={`${id}-who`} value={labeller} onChange={(e) => setLabeller(e.target.value)} maxLength={128} className="h-8" required />
        </label>
      </div>
      <Button type="submit" size={compact ? "sm" : "default"} disabled={save.isPending}>
        {save.isPending ? <Spinner data-icon="inline-start" /> : <TagIcon data-icon="inline-start" />}
        {save.isPending ? "Saving" : "Save label"}
      </Button>
      {save.isError && <ErrorNote title="The label was not saved" error={save.error} />}
    </form>
  )
}
