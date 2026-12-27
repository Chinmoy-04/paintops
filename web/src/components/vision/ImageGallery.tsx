import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { ErrorNote } from "@/components/page"
import { WriteControls } from "@/components/read-only"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api, apiUrl } from "@/lib/api"
import { ago, words } from "@/lib/format"
import { boothName } from "@/lib/plant"
import type { ImageInfo } from "@/lib/types"
import { cn } from "@/lib/utils"
import { LabelForm } from "./LabelForm"

type Filter = "all" | "needs_label"

/** Recent panel images with what the model saw; "Needs label" is the labelling queue. */
export function ImageGallery() {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<Filter>("all")
  const [heat, setHeat] = useState(false)
  const images = useQuery({
    queryKey: ["images", filter],
    queryFn: () => api.images(filter === "all" ? undefined : "needs_label"),
    refetchInterval: 5_000,
  })
  const queue = useQuery({ queryKey: ["images", "needs_label"], queryFn: () => api.images("needs_label"), refetchInterval: 5_000 })
  const waiting = queue.data?.length ?? 0

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup value={[filter]} onValueChange={(v: string[]) => v[0] && setFilter(v[0] as Filter)} variant="outline" size="sm" aria-label="Which images">
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="needs_label" className={cn(waiting > 0 && "text-st-wait")}>
            Needs label <span className="tabular">{waiting}</span>
          </ToggleGroupItem>
        </ToggleGroup>
        <Toggle pressed={heat} onPressedChange={setHeat} variant="outline" size="sm" className="ml-auto">
          Heatmaps
        </Toggle>
      </div>
      {images.isError ? (
        <ErrorNote error={images.error} />
      ) : !images.data ? (
        <Skeleton className="h-40" />
      ) : images.data.length === 0 ? (
        <Empty className="panel py-10">
          <EmptyHeader>
            <EmptyTitle>{filter === "all" ? "No images yet" : "Nothing to label"}</EmptyTitle>
            <EmptyDescription>
              {filter === "all"
                ? "Upload a panel image, or turn on the n8n line simulator: it sends synthetic images."
                : "Images the model is unsure about wait here for a person."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {images.data.map((img) => (
            <GalleryItem
              key={img.image_id}
              img={img}
              heat={heat}
              onLabelled={() => {
                for (const key of ["images", "stats", "investigations"]) qc.invalidateQueries({ queryKey: [key] })
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

const IMAGE_STATUS: Record<string, { text: string; cls: string }> = {
  pending: { text: "Classifying", cls: "text-st-run" },
  classified: { text: "Model", cls: "text-muted-foreground" },
  needs_label: { text: "Needs label", cls: "text-st-wait" },
  labelled: { text: "Labelled", cls: "text-st-ok" },
}

function GalleryItem({ img, heat, onLabelled }: { img: ImageInfo; heat: boolean; onLabelled: () => void }) {
  const shown = img.label ?? img.predicted_type
  const st = IMAGE_STATUS[img.status] ?? { text: img.status, cls: "text-muted-foreground" }
  const href = img.investigation_id ? `#/investigations/${img.investigation_id}` : undefined
  return (
    <li className={cn("flex flex-col overflow-hidden panel", img.status === "needs_label" ? "border-st-wait/60" : "border-border")}>
      <a href={href} className="group relative block aspect-square bg-background" aria-label={`Open the investigation of ${img.event_id}`}>
        <img src={apiUrl(img.image_url)} alt={`Panel image, ${words(shown) || "unlabelled"}`} className="size-full object-cover" loading="lazy" />
        {img.heatmap_url && (
          <img src={apiUrl(img.heatmap_url)} alt="" aria-hidden loading="lazy" className={cn("pointer-events-none absolute inset-0 size-full object-cover transition-[clip-path] duration-700 ease-paint motion-reduce:transition-none", heat ? "[clip-path:inset(0)]" : "[clip-path:inset(0_100%_0_0)] group-hover:[clip-path:inset(0)] group-focus-visible:[clip-path:inset(0)]")} />
        )}
      </a>
      <div className="flex flex-col gap-0.5 p-2 text-xs">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium capitalize">{shown ? words(shown) : "unclassified"}</span>
          {img.confidence !== null && img.status !== "labelled" && (
            <span className="tabular text-muted-foreground">{Math.round(img.confidence * 100)}%</span>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-2 text-muted-foreground">
          <span className={st.cls}>
            {st.text}
            {img.status === "labelled" && img.labelled_by ? ` by ${img.labelled_by}` : ""}
          </span>
          <span>{boothName(img.booth_id)}</span>
        </div>
        <span className="text-muted-foreground">{ago(img.created_at)}</span>
        {img.status === "needs_label" && img.investigation_id && img.investigation_status === "awaiting_label" && (
          <div className="mt-2 border-t border-border pt-2">
            <WriteControls><LabelForm investigationId={img.investigation_id} suggested={img.predicted_type} compact onDone={onLabelled} /></WriteControls>
          </div>
        )}
      </div>
    </li>
  )
}
