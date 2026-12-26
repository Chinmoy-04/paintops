import { Term } from "@/components/Term"
import { WriteControls } from "@/components/read-only"
import { DEFECT_TERMS, isTerm } from "@/content/terms"
import { apiUrl } from "@/lib/api"
import { words } from "@/lib/format"
import type { InvestigationDetail } from "@/lib/types"
import { cn } from "@/lib/utils"
import { LabelForm } from "@/components/vision/LabelForm"

/** A report that came with a photo: the photo, where the model looked, and its answer, from left to right. `seen`: the model has looked. */
export function Specimen({ detail, seen, asking, onLabelled }: { detail: InvestigationDetail; seen: boolean; asking: boolean; onLabelled: () => Promise<void> }) {
  const img = detail.image
  if (!img) return null
  // the steps can be ahead of the details, which are fetched again when the run pauses or ends
  const answered = seen && img.status !== "pending"
  // the other kinds only when the model had doubts; otherwise they would repeat the answer
  const probs = Object.entries(img.probabilities ?? {}).filter(([, p]) => p >= 0.01).sort((a, b) => b[1] - a[1])
  const name = (id: string) => (id in DEFECT_TERMS ? DEFECT_TERMS[id as keyof typeof DEFECT_TERMS].label : words(id).replace(/^./, (x) => x.toUpperCase()))
  const sure = (img.confidence ?? 0) >= 0.995 ? "over 99" : Math.round((img.confidence ?? 0) * 100)
  return (
    <section aria-labelledby="photo" className="panel flex flex-col gap-4 p-5">
      <h2 id="photo" className="text-lg font-semibold">
        The photo, and what the <Term id="vision_model">vision model</Term> saw
      </h2>
      <div className="grid gap-5 sm:grid-cols-[1fr_1fr_1.35fr]">
        <figure className="flex flex-col gap-2">
          <img src={apiUrl(img.image_url)} alt="The panel photo sent with the report" className="aspect-square w-full rounded-sm bg-background object-cover" />
          <figcaption className="text-sm">The photo</figcaption>
        </figure>
        <figure className="flex flex-col gap-2">
          <div className="relative aspect-square overflow-hidden rounded-sm bg-background">
            <img src={apiUrl(img.image_url)} alt="" className="size-full object-cover" />
            {!answered ? null : img.heatmap_url ? (
              <div className="specimen-scan absolute inset-0">
                <img src={apiUrl(img.heatmap_url)} alt="The same photo with the areas marked that counted for the answer" className="size-full object-cover" />
              </div>
            ) : (
              <p className="absolute inset-0 grid place-items-center bg-background/85 p-4 text-center text-sm">No answer from the vision service</p>
            )}
          </div>
          <figcaption className="text-sm">
            <Term id="heatmap" beside />
          </figcaption>
        </figure>
        <div className="flex min-w-0 flex-col gap-2.5">
          <p className="text-sm">
            {!answered ? (
              "The model is looking at the photo."
            ) : img.predicted_type ? (
              <>
                <strong className="font-semibold">{isTerm(img.predicted_type) ? <Term id={img.predicted_type} /> : name(img.predicted_type)}</strong>, <span className="tabular">{sure}%</span> sure
              </>
            ) : (
              "The model gave no answer."
            )}
          </p>
          {probs.length > 1 && <ul className={cn("flex flex-col gap-1.5", !answered && "invisible")} aria-label="How likely the model finds each kind">
            {probs.slice(0, 4).map(([cls, p], i) => (
              <li key={cls} className="grid grid-cols-[minmax(0,7.5rem)_1fr_2.75rem] items-center gap-2 text-sm">
                <span className={cn("truncate", i === 0 && "font-semibold")}>{name(cls)}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className={cn("block h-full rounded-full", i === 0 ? "bg-st-run" : "bg-muted-foreground/60")} style={{ width: `${p * 100}%` }} />
                </span>
                <span className="tabular text-right">{Math.round(p * 100)}%</span>
              </li>
            ))}
          </ul>}
          {answered && img.label && img.labelled_by && (
            <p className="text-sm">
              {img.labelled_by} named it: <strong className="font-semibold">{name(img.label)}</strong>. The person's answer counts.
            </p>
          )}
          {answered && img.error && <p className="text-sm break-words text-muted-foreground">{img.error}</p>}
          {img.model_version && <p className={cn("text-sm text-muted-foreground", !answered && "invisible")}>Model {img.model_version}</p>}
        </div>
      </div>
      {asking && (
        <div className="flagged flex flex-col gap-3 rounded-md p-4">
          <p className="text-sm">
            <strong className="font-semibold">What do you see?</strong> {img.predicted_type ? "The model was not sure enough to use its own answer." : "The model gave no answer."} The investigation goes on with yours.
          </p>
          <WriteControls>
            <LabelForm investigationId={detail.investigation_id} suggested={img.predicted_type} onDone={onLabelled} />
          </WriteControls>
        </div>
      )}
    </section>
  )
}
