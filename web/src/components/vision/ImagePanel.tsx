import { useState } from "react"
import { Toggle } from "@/components/ui/toggle"
import { WriteControls } from "@/components/read-only"
import { apiUrl } from "@/lib/api"
import { words } from "@/lib/format"
import type { InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"
import { LabelForm } from "./LabelForm"

/** The event's panel image, the Grad-CAM heatmap over it, and the model's probabilities. */
export function ImagePanel({ detail, onLabelled }: { detail: InvestigationDetail; onLabelled: () => Promise<void> }) {
  const img = detail.image
  const [heat, setHeat] = useState(true)
  if (!img) return <p className="text-sm text-muted-foreground">This event came with a defect label, not an image.</p>
  const probs = Object.entries(img.probabilities ?? {}).sort((a, b) => b[1] - a[1])
  const waiting = detail.status === "awaiting_label"

  return (
    <div className="flex flex-col gap-4">
      <figure className="flex flex-col gap-2">
        <div className="relative aspect-square w-full max-w-[420px] overflow-hidden rounded-sm border border-border bg-background">
          <img src={apiUrl(img.image_url)} alt="Panel image sent with the event" className="size-full object-contain" />
          {heat && img.heatmap_url && (
            <img src={apiUrl(img.heatmap_url)} alt="" aria-hidden className="pointer-events-none absolute inset-0 size-full object-contain" />
          )}
        </div>
        <figcaption className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {img.heatmap_url ? "Heatmap: where the model looked for its top class (Grad-CAM)." : "No heatmap: the vision service did not answer."}
          </span>
          {img.heatmap_url && (
            <Toggle pressed={heat} onPressedChange={setHeat} variant="outline" size="sm">
              Heatmap
            </Toggle>
          )}
        </figcaption>
      </figure>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Model says</dt>
        <dd className="capitalize">
          {img.predicted_type ? `${words(img.predicted_type)}, ${Math.round((img.confidence ?? 0) * 100)}%` : "no answer"}
        </dd>
        <dt className="text-muted-foreground">Label used</dt>
        <dd>
          {img.label ? <span className="capitalize">{words(img.label)}</span> : waiting ? "Waiting for a person" : "The event's own label"}
          {img.labelled_by && <span className="text-muted-foreground"> (by {img.labelled_by})</span>}
        </dd>
        {img.model_version && (
          <>
            <dt className="text-muted-foreground">Model</dt>
            <dd className="font-mono text-xs">{img.model_version}</dd>
          </>
        )}
      </dl>
      {img.error && <p className="text-xs text-st-fail">{img.error}</p>}

      {probs.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label="Class probabilities">
          {probs.map(([cls, p]) => (
            <li key={cls} className="grid grid-cols-[120px_1fr_40px] items-center gap-2 text-xs">
              <span className="truncate capitalize">{words(cls)}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                <span className={cn("block h-full", cls === img.predicted_type ? "bg-st-run" : "bg-muted-foreground/50")} style={{ width: `${p * 100}%` }} />
              </span>
              <span className="tabular text-right text-muted-foreground">{(p * 100).toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      )}

      {waiting && (
        <div className="tape flex flex-col gap-2 rounded-sm border border-st-wait/60 bg-card p-3">
          <p className="text-sm">
            The model was not sure enough to use its answer (or the vision service did not answer). Choose the label; the investigation then continues.
          </p>
          <WriteControls><LabelForm investigationId={detail.investigation_id} suggested={img.predicted_type} onDone={onLabelled} /></WriteControls>
        </div>
      )}
    </div>
  )
}
