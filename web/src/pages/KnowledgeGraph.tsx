import { useQueries, useQuery } from "@tanstack/react-query"
import { BoxIcon, ListIcon, RouteIcon } from "lucide-react"
import { useState } from "react"
import { Graph3D, KIND_ICON } from "@/components/kg/Graph3D"
import { PlantTrail, type Trail } from "@/components/kg/PlantTrail"
import { ErrorNote, PageHeader, Section } from "@/components/page"
import { Term } from "@/components/Term"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import { docTitle, entityName, KIND_LABEL, KINDS, kindName, verb } from "@/lib/kg"
import { boothName, defectName } from "@/lib/plant"
import { href, navigate } from "@/lib/router"
import { plain } from "@/lib/search"
import { incidentTitle, placeOf, stopsOf, whyLinked, type Stop } from "@/lib/trail"
import type { KgEntityDetail, KgRelated } from "@/lib/types"
import { usePicture } from "@/lib/use-picture"
import { cn } from "@/lib/utils"

const DEFECTS = ["orange_peel", "runs_sags", "dust_inclusion", "uneven_coverage", "fisheye_craters", "color_mismatch"]
const DEFAULT_ENTITY = "BOOTH-05"
const selectClass = "h-8 rounded-lg border border-input bg-input/30 px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

/** The same graph as text: every link as a sentence, the chosen thing's own links first. */
function LinkList({ detail, centre }: { detail: KgEntityDetail; centre: string }) {
  const by = new Map(detail.entities.map((e) => [e.id, e]))
  const own = (e: { source: string; target: string }) => e.source === centre || e.target === centre
  const Name = ({ id }: { id: string }) => {
    const e = by.get(id)
    return id === centre ? <strong className="font-semibold">{e ? entityName(e) : id}</strong> : <a className="underline decoration-foreground/30 underline-offset-4 hover:decoration-current" href={href({ name: "graph", entity: id })}>{e ? entityName(e) : id}</a>
  }
  return (
    <ul className="panel divide-y divide-border text-sm">
      {[...detail.edges].sort((a, b) => Number(own(b)) - Number(own(a)) || a.relation.localeCompare(b.relation)).map((e) => (
        <li key={`${e.source}|${e.relation}|${e.target}`} className="px-4 py-2.5">
          <Name id={e.source} /> <span className="text-muted-foreground">{verb(e.relation, true)}</span> <Name id={e.target} />
        </li>
      ))}
    </ul>
  )
}

type View = "plant" | "model" | "list"
const VIEWS = [["plant", "Trails", RouteIcon], ["model", "All links", BoxIcon], ["list", "List", ListIcon]] as const
function ViewChoice({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <ToggleGroup variant="outline" aria-label="Show" value={[view]} onValueChange={(v) => v[0] && onView(v[0] as View)} className="relative z-20">
      {VIEWS.map(([id, label, Icon]) => <ToggleGroupItem key={id} value={id}><Icon aria-hidden /> {label}</ToggleGroupItem>)}
    </ToggleGroup>
  )
}

/** The plant knowledge graph: first the trails the agents follow from a booth to old incidents, then everything that is linked. */
export function KnowledgeGraph({ entity }: { entity?: string }) {
  const centre = entity ?? DEFAULT_ENTITY
  const isBooth = centre.startsWith("BOOTH-") && !centre.includes(":")
  const [wish, setWish] = useState<View>("plant")
  // only a booth has trails; on a phone the model has no room for its names, so the list comes first there
  const view = wish === "plant" && !isBooth ? (matchMedia("(min-width: 40rem)").matches ? "model" : "list") : wish
  const onView = (v: View) => {
    setWish(v)
    if (v === "plant" && !isBooth) navigate({ name: "graph", entity: DEFAULT_ENTITY })
  }
  return view === "plant" ? <Trails booth={centre} onView={onView} /> : <Links centre={centre} as={view} onView={onView} />
}

/** Has this happened before? One booth, one defect, and the reports the agents would find. */
function Trails({ booth, onView }: { booth: string; onView: (v: View) => void }) {
  const [defect, setDefect] = useState("fisheye_craters")
  const [picked, setPicked] = useState({ at: "", id: "" }) // a choice counts for its own booth and defect only
  const pick = picked.at === `${booth}/${defect}` ? picked.id : null
  const setPick = (id: string) => setPicked({ at: `${booth}/${defect}`, id })
  const picture = usePicture()
  const detail = useQuery({ queryKey: ["kg-entity", booth, 1, defect], queryFn: () => api.kgEntity(booth, 1, defect), placeholderData: (p) => p })
  const docs = (detail.data?.related_documents ?? []).filter((d) => d.doc_type === "incident")
  const same = docs.filter((d) => d.matches_defect)
  const other = docs.filter((d) => !d.matches_defect)
  const chosen = docs.find((d) => d.doc_id === pick) ?? same.at(-1) ?? null // the longest trail first: a report nobody would have found by looking at this booth alone
  const shown = chosen && !same.includes(chosen) ? [...same, chosen] : same
  // where each incident happened is a link of the report itself
  const places = useQueries({ queries: shown.map((d) => ({ queryKey: ["kg-entity", d.doc_id, 1, ""], queryFn: () => api.kgEntity(d.doc_id, 1), staleTime: Infinity })) })
  const start = detail.data?.entity.id ?? booth
  const trails: Trail[] = shown.map((d, i) => {
    const stops = stopsOf(start, d)
    const booths = (places[i].data?.entities ?? []).filter((e) => e.kind === "booth").map((e) => e.id).sort()
    return { id: d.doc_id, stops, end: placeOf(stops, booths) }
  })

  const row = (d: KgRelated) => {
    const stops = stopsOf(start, d)
    return <Report key={d.doc_id} doc={d} stops={stops} open={d === chosen} steps={!picture} onOpen={() => setPick(d.doc_id)} />
  }
  return (
    <div className="grid gap-x-8 gap-y-6 px-5 pt-10 pb-10 md:pt-14 lg:px-8 xl:min-h-[calc(100dvh-5rem)] xl:grid-cols-[25rem_minmax(0,1fr)]">
      <div className="relative z-20 flex min-w-0 flex-col gap-5">
        <h1 className="display text-[clamp(1.9rem,3.1vw,2.9rem)] text-paint">Knowledge graph</h1>
        <p className="text-base text-pretty">
          Has this happened before? The agents start at the booth and follow what it <Term id="knowledge_graph">shares</Term> with other booths until they reach an old report.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select className={selectClass} aria-label="Defect" value={defect} onChange={(e) => setDefect(e.target.value)}>
            {DEFECTS.map((x) => <option key={x} value={x}>{defectName(x)}</option>)}
          </select>
          <span>in</span>
          <select className={selectClass} aria-label="Booth" value={booth} onChange={(e) => navigate({ name: "graph", entity: e.target.value })}>
            {Array.from({ length: 9 }, (_, i) => `BOOTH-0${i + 1}`).map((id) => <option key={id} value={id}>{boothName(id)}</option>)}
          </select>
        </div>
        {detail.isError ? <ErrorNote error={detail.error} /> : !detail.data ? <Skeleton className="h-56" /> : (
          <>
            <section className="panel overflow-hidden" aria-labelledby="found">
              <h2 id="found" className="px-4 pt-3.5 pb-3 text-lg font-semibold" aria-live="polite">
                {same.length ? (same.length === 1 ? "Yes, in 1 old report" : `Yes, in ${same.length} old reports`) : "No report of this yet"}
              </h2>
              {same.length ? <ul>{same.map(row)}</ul> : <p className="border-t border-border px-4 py-3">No linked report is about this defect. The agents say so in their evidence.</p>}
            </section>
            {other.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                  {other.length === 1 ? "1 linked report is" : `${other.length} linked reports are`} about other defects
                </summary>
                <ul className="panel mt-2 overflow-hidden">{other.map(row)}</ul>
              </details>
            )}
          </>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="self-end max-xl:self-start"><ViewChoice view="plant" onView={onView} /></div>
        {picture && detail.data && <PlantTrail start={start} trails={trails} chosen={chosen?.doc_id ?? null} onStart={(id) => navigate({ name: "graph", entity: id })} onChoose={setPick} />}
      </div>
    </div>
  )
}

/** One old incident: why it is linked, and, when chosen, what it says. */
function Report({ doc, stops, open, steps, onOpen }: { doc: KgRelated; stops: Stop[]; open: boolean; steps: boolean; onOpen: () => void }) {
  return (
    <li className="border-t border-border first:border-t-0 [h2+ul>&]:first:border-t">
      <button type="button" aria-expanded={open} onClick={onOpen} className={cn("flex w-full flex-col gap-0.5 px-4 py-3 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset", open && "pb-1.5")}>
        <span className={cn("text-base leading-snug font-semibold", open && "text-paint")}>{incidentTitle(doc)}</span>
        <span className="text-sm">{whyLinked(stops)}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 px-4 pb-3.5 text-sm">
          {steps && (
            <ol className="flex flex-col gap-1">
              {stops.map((s) => <li key={s.id}>{s.by && <span className="text-muted-foreground">{s.by} </span>}{s.name}</li>)}
            </ol>
          )}
          {doc.quote && <blockquote className="line-clamp-4 text-muted-foreground">{plain(doc.quote)}</blockquote>}
          <a className="self-start font-mono underline decoration-foreground/30 underline-offset-4 hover:decoration-current" href={href({ name: "graph", entity: doc.doc_id })}>{doc.doc_id}</a>
        </div>
      )}
    </li>
  )
}

/** Any thing, everything it is linked to, and the documents those links lead to. */
function Links({ centre, as, onView }: { centre: string; as: "model" | "list"; onView: (v: View) => void }) {
  const [text, setText] = useState("")
  const [kind, setKind] = useState("booth")
  const [hops, setHops] = useState(1)
  const [defect, setDefect] = useState("")
  const list = useQuery({ queryKey: ["kg-entities", text, kind], queryFn: () => api.kgEntities(text, kind || undefined), placeholderData: (p) => p })
  const detail = useQuery({ queryKey: ["kg-entity", centre, hops, defect], queryFn: () => api.kgEntity(centre, hops, defect || undefined), placeholderData: (p) => p })
  const d = detail.data
  const name = d ? entityName(d.entity) : ""
  const docs = d?.related_documents ?? []

  return (
    <div className="flex flex-col">
      <PageHeader title="Knowledge graph" meta={<p className="max-w-[62ch] text-base">Everything the agents know about the plant, and how it is linked. Choose a thing to see what it is connected to.</p>} />
      <div className="grid gap-x-8 gap-y-8 px-5 pb-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="flex min-w-0 flex-col gap-3" aria-label="Connections">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">
              {name} {d && d.entity.id !== name && <span className="font-mono text-sm font-normal text-muted-foreground">{d.entity.id}</span>}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <ToggleGroup variant="outline" aria-label="How far to follow the links" value={[String(hops)]} onValueChange={(v) => v[0] && setHops(Number(v[0]))}>
                <ToggleGroupItem value="1">1 step</ToggleGroupItem>
                <ToggleGroupItem value="2">2 steps</ToggleGroupItem>
              </ToggleGroup>
              <ViewChoice view={as} onView={onView} />
            </div>
          </div>
          {detail.isError ? <ErrorNote error={detail.error} /> : !d ? <Skeleton className="h-[30rem]" /> : as === "list" ? <LinkList detail={d} centre={d.entity.id} /> : <Graph3D detail={d} centre={d.entity.id} onOpen={(id) => navigate({ name: "graph", entity: id })} />}
        </section>

        <div className="flex min-w-0 flex-col gap-8">
          <Section title="Start from">
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search names and numbers" aria-label="Search the graph" />
            <select className={selectClass} aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Everything</option>
              {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
            {list.isError ? <ErrorNote error={list.error} /> : (
              <ul className="panel max-h-56 overflow-y-auto p-1.5">
                {list.data?.length === 0 && <li className="px-2 py-1.5 text-sm text-muted-foreground">Nothing has that name.</li>}
                {list.data?.map((e) => {
                  const Icon = KIND_ICON[e.kind]
                  return (
                    <li key={e.id}>
                      <a href={href({ name: "graph", entity: e.id })} aria-current={e.id === centre ? "true" : undefined} className={cn("flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-accent/60", e.id === centre && "bg-accent")}>
                        {Icon && <Icon className="size-4 shrink-0 text-st-run" aria-hidden />}
                        <span className="truncate" title={e.label}>{entityName(e)}</span>
                        <span className="ml-auto shrink-0 text-muted-foreground">{e.kind === "equipment" ? String(e.id).split(":")[0].replace("BOOTH-0", "Booth ") : e.kind === "booth" ? String(e.booth_type) : kindName(e)}</span>
                      </a>
                    </li>
                  )
                })}
              </ul>
            )}
          </Section>

          <Section title="Documents it leads to">
            <label className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              Best passage for
              <select className={selectClass} value={defect} onChange={(e) => setDefect(e.target.value)}>
                <option value="">any defect</option>
                {DEFECTS.map((x) => <option key={x} value={x}>{defectName(x)}</option>)}
              </select>
            </label>
            {d && docs.length === 0 && <p className="text-sm text-muted-foreground">No document within three steps.</p>}
            <ol className="flex flex-col gap-3">
              {docs.map((doc) => (
                <li key={doc.doc_id} className="panel flex flex-col gap-2 p-4 text-sm">
                  <a href={href({ name: "graph", entity: doc.doc_id })} className="text-base leading-snug font-medium hover:underline">{docTitle(doc.title, doc.doc_id)}</a>
                  <p className="text-muted-foreground">
                    <span className="font-mono">{doc.doc_id}</span>, {doc.hops} <Term id="hop">{doc.hops > 1 ? "steps" : "step"}</Term> away{doc.matches_defect && <span className="text-foreground">, about this defect</span>}
                  </p>
                  <details>
                    <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Path and passage</summary>
                    <ol className="mt-2 flex flex-col gap-1 font-mono text-xs break-words text-muted-foreground">{doc.path.map((step) => <li key={step}>{step}</li>)}</ol>
                    {doc.quote && <blockquote className="mt-2 whitespace-pre-line">{doc.quote}</blockquote>}
                  </details>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </div>
  )
}
