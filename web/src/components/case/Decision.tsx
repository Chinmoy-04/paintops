import { CheckIcon, PencilIcon, RotateCcwIcon, XIcon, type LucideIcon } from "lucide-react"
import { useRef, useState } from "react"
import { WriteControls } from "@/components/read-only"
import { Term } from "@/components/Term"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { likelyReason, type Case } from "@/lib/case"
import { clean, words } from "@/lib/format"
import type { RunSource } from "@/lib/run-source"
import type { Decision as Choice, TicketDraft, TicketDraftEdit } from "@/lib/types"

const MAX_REVISIONS = 2 // app/graph/routing.py

/** "[SYNTHETIC] Inspect orange_peel at BOOTH-03" as a person would write it. */
export const readable = (title: string) => words(clean(title)).replace(/^\[SYNTHETIC\]\s*/, "").replace(/ \(rev (\d)\)$/, ", revision $1")

type Props = { c: Case; recorded: boolean; onDecide: RunSource["decide"] }

/** The one moment a person is needed: what is proposed, why, and three choices that say what they do. */
export function Decision({ c, recorded, onDecide }: Props) {
  const [reviewer, setReviewer] = useState(() => localStorage.getItem("paintops.reviewer") ?? "")
  const [comment, setComment] = useState("")
  const [edit, setEdit] = useState<TicketDraftEdit | null>(null)
  const [missing, setMissing] = useState<"name" | "comment" | null>(null)
  const [pending, setPending] = useState<Choice | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const name = useRef<HTMLInputElement>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  const draft = c.draft
  if (!draft) return null
  const left = MAX_REVISIONS - c.revisions
  const reason = likelyReason(c)
  const changes = changed(draft, edit)

  const choose = async (decision: Choice) => {
    if (!recorded) {
      if (!reviewer.trim()) {
        setMissing("name")
        name.current?.focus()
        return
      }
      if (decision === "revise" && !comment.trim()) {
        setMissing("comment")
        note.current?.focus()
        return
      }
      localStorage.setItem("paintops.reviewer", reviewer.trim())
    }
    setMissing(null)
    setFailure(null)
    setPending(decision)
    try {
      await onDecide({ decision, reviewer: reviewer.trim(), comment: comment.trim(), draft: decision === "approved" ? changes : undefined })
      setComment("")
      setEdit(null)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
    } finally {
      setPending(null)
    }
  }
  const option = (decision: Choice, label: string, effect: string, Icon: LucideIcon, disabled = false) => (
    <div className="flex items-center gap-3">
      <Button
        type="button"
        size="lg"
        variant={decision === "approved" ? "default" : "outline"}
        disabled={pending !== null || disabled}
        onClick={() => choose(decision)}
        aria-describedby={`effect-${decision}`}
        className="w-34 pointer-coarse:h-11"
      >
        {pending === decision ? <Spinner data-icon="inline-start" /> : <Icon data-icon="inline-start" />}
        {label}
      </Button>
      <p id={`effect-${decision}`} className="min-w-0 flex-1 text-sm leading-snug text-muted-foreground">
        {effect}
      </p>
    </div>
  )

  return (
    <section id="decision" aria-labelledby="decision-title" className="panel flagged flex scroll-mt-6 flex-col gap-4 p-5">
      <div className="flex flex-col gap-1.5">
        <h2 id="decision-title" className="text-lg font-semibold">
          Your decision
        </h2>
        <p className="text-sm">
          The agents propose a ticket: <strong className="font-semibold">{readable(draft.title)}</strong>, {draft.priority} priority.
        </p>
        {!reason && <p className="text-sm">No specialist found a clear cause, so the ticket asks for a check at the booth.</p>}
        {reason && (
          <p className="text-sm">
            <span className="text-muted-foreground">Likely reason: </span>
            {reason} <span className="text-muted-foreground">This is a </span>
            <Term id="hypothesis">hypothesis</Term>
            <span className="text-muted-foreground">, not a proven cause.</span>
          </p>
        )}
      </div>

      {recorded ? (
        <p className="text-sm text-muted-foreground">This is a recorded run. Your choice shows what really happened after that decision; nothing is stored.</p>
      ) : (
        <WriteControls>
          <FieldGroup className="gap-3">
            <Field data-invalid={missing === "name" || undefined}>
              <FieldLabel htmlFor="reviewer">
                Your name <span className="font-normal text-muted-foreground">(stored with the decision)</span>
              </FieldLabel>
              <Input id="reviewer" ref={name} value={reviewer} onChange={(e) => setReviewer(e.target.value)} maxLength={128} autoComplete="name" aria-invalid={missing === "name"} aria-describedby="reviewer-help" />
              {missing === "name" && <FieldError id="reviewer-help">Enter your name first. It is stored with the decision.</FieldError>}
            </Field>
            <Field data-invalid={missing === "comment" || undefined}>
              <FieldLabel htmlFor="comment">
                Comment <span className="font-normal text-muted-foreground">(needed only for a revision)</span>
              </FieldLabel>
              <Textarea id="comment" ref={note} value={comment} onChange={(e) => setComment(e.target.value)} rows={1} className="min-h-10" maxLength={2000} aria-invalid={missing === "comment"} aria-describedby="comment-help" />
              {missing === "comment" && <FieldError id="comment-help">Say what should change, so that the next draft can include it.</FieldError>}
            </Field>
          </FieldGroup>
        </WriteControls>
      )}

      <WriteControls off={recorded}>
        <div className="flex flex-col gap-2.5" role="group" aria-label="Your choices">
          {option("approved", changes ? "Approve edited" : "Approve", `Creates one ticket${changes ? " with your changes" : ""} and closes the case.`, CheckIcon)}
          {option("revise", "Revise", left > 0 ? `Sends the draft back${recorded ? "" : " with your comment"}. It returns to you. Possible ${left === 1 ? "once more" : "twice"}.` : "Not possible any more: two revisions were used.", RotateCcwIcon, left <= 0)}
          {option("rejected", "Reject", "Closes the case without a ticket.", XIcon)}
        </div>
      </WriteControls>
      {failure && (
        <Alert variant="destructive">
          <AlertTitle>Your decision was not stored</AlertTitle>
          <AlertDescription>{failure} Nothing has changed, so you can try again.</AlertDescription>
        </Alert>
      )}
      <Draft draft={draft} edit={edit} onEdit={recorded ? null : setEdit} />
      <p className="text-xs text-muted-foreground">
        Why a person? <Term id="human_in_the_loop">Human in the loop</Term>: the agents can propose a ticket, but only you can create it.
      </p>
    </section>
  )
}

function changed(draft: TicketDraft, edit: TicketDraftEdit | null): TicketDraftEdit | undefined {
  if (!edit) return undefined
  const out: TicketDraftEdit = {}
  if (edit.title?.trim() && edit.title !== draft.title) out.title = edit.title.trim()
  if (edit.description?.trim() && edit.description !== draft.description) out.description = edit.description
  if (edit.priority && edit.priority !== draft.priority) out.priority = edit.priority
  return Object.keys(out).length ? out : undefined
}

/** The whole draft, folded. A reviewer can change it before approving (`onEdit`). */
export function Draft({ draft, edit = null, onEdit = null }: { draft: TicketDraft; edit?: TicketDraftEdit | null; onEdit?: ((e: TicketDraftEdit | null) => void) | null }) {
  return (
    <details className="group rounded-md border border-border" open={edit ? true : undefined}>
      <summary className="flex min-h-9 cursor-pointer items-center px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/60 pointer-coarse:min-h-11">Read the whole draft{onEdit && " or change it"}</summary>
      <div className="flex flex-col gap-3 border-t border-border p-3">
        {edit && onEdit ? (
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="draft-title">Title</FieldLabel>
              <Input id="draft-title" value={edit.title ?? draft.title} onChange={(e) => onEdit({ ...edit, title: e.target.value })} maxLength={300} />
            </Field>
            <Field>
              <FieldLabel htmlFor="draft-priority">Priority</FieldLabel>
              <select id="draft-priority" value={edit.priority ?? draft.priority} onChange={(e) => onEdit({ ...edit, priority: e.target.value })} className="h-9 rounded-md border border-input bg-card px-2 text-sm">
                {["low", "medium", "high", "critical"].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </Field>
            <Field>
              <FieldLabel htmlFor="draft-description">Description</FieldLabel>
              <Textarea id="draft-description" value={edit.description ?? draft.description} onChange={(e) => onEdit({ ...edit, description: e.target.value })} rows={8} />
              <FieldDescription className="text-xs">Approving creates the ticket with your changes. They are recorded.</FieldDescription>
            </Field>
          </FieldGroup>
        ) : (
          <>
            <p className="text-sm font-medium">{clean(draft.title)}</p>
            <pre className="max-h-64 overflow-auto font-sans text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground" tabIndex={0}>
              {clean(draft.description)}
            </pre>
          </>
        )}
        {onEdit && (
          <WriteControls>
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onEdit(edit ? null : {})}>
              <PencilIcon data-icon="inline-start" />
              {edit ? "Undo my changes" : "Change the draft"}
            </Button>
          </WriteControls>
        )}
      </div>
    </details>
  )
}
