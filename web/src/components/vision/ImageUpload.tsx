import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ImageUpIcon } from "lucide-react"
import { useState } from "react"
import { ErrorNote } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"
import { boothName, COATS } from "@/lib/plant"
import { navigate } from "@/lib/router"

const MAX_BYTES = 5_000_000 // the vision service's limit

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"))
    reader.readAsDataURL(file)
  })
}

/** Send a panel image as a new inspection event; the vision model labels it. */
export function ImageUpload() {
  const qc = useQueryClient()
  const booths = useQuery({ queryKey: ["booths"], queryFn: api.booths })
  const [booth, setBooth] = useState("BOOTH-03")
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [tooBig, setTooBig] = useState(false)

  const send = useMutation({
    mutationFn: async () => {
      const b = booths.data?.find((x) => x.booth_id === booth)
      if (!file || !b) throw new Error("Choose a booth and an image first")
      const stamp = Date.now().toString(36).toUpperCase()
      return api.postImageEvent({
        event_id: `QC-IMG-${stamp}`,
        timestamp: new Date().toISOString(),
        plant_id: b.plant_id,
        production_line: b.production_line,
        booth_id: b.booth_id,
        body_id: `CAR-IMG-${stamp}`,
        image: await readAsDataUrl(file),
        source: "control_room_upload",
      })
    },
    onSuccess: (res) => {
      for (const key of ["stats", "images"]) qc.invalidateQueries({ queryKey: [key] })
      navigate({ name: "investigation", id: res.investigation_id })
    },
  })

  return (
    <form
      className="flex flex-col gap-3 panel p-4"
      onSubmit={(e) => {
        e.preventDefault()
        send.mutate()
      }}
    >
      <div className="flex gap-3">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-dashed border-border bg-background">
          {preview ? (
            <img src={preview} alt="Chosen panel image" className="size-full object-cover" />
          ) : (
            <ImageUpIcon className="size-6 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground" htmlFor="upload-file">
            Panel image (PNG or JPEG, up to 5 MB)
            <input
              id="upload-file"
              type="file"
              accept="image/png,image/jpeg"
              className="text-sm text-foreground file:mr-2 file:rounded-sm file:border file:border-border file:bg-background file:px-2 file:py-1 file:text-xs file:text-foreground"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null
                setTooBig(!!f && f.size > MAX_BYTES)
                setFile(f && f.size <= MAX_BYTES ? f : null)
                if (preview) URL.revokeObjectURL(preview)
                setPreview(f ? URL.createObjectURL(f) : null)
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground" htmlFor="upload-booth">
            Booth
            <select
              id="upload-booth"
              value={booth}
              onChange={(e) => setBooth(e.target.value)}
              className="h-8 rounded-md border border-input bg-input/20 px-2 text-sm text-foreground"
            >
              {(booths.data ?? []).map((b) => (
                <option key={b.booth_id} value={b.booth_id}>
                  {boothName(b.booth_id)}, {COATS[b.booth_type]?.label ?? b.booth_type}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {tooBig && <p className="text-xs text-st-fail">That file is larger than 5 MB.</p>}
      <Button type="submit" disabled={!file || send.isPending}>
        {send.isPending ? <Spinner data-icon="inline-start" /> : <ImageUpIcon data-icon="inline-start" />}
        {send.isPending ? "Sending" : "Classify and investigate"}
      </Button>
      {send.isError && <ErrorNote title="The photo was not sent" error={send.error} />}
    </form>
  )
}
