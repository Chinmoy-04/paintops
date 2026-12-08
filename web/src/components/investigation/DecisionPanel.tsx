import { useMutation } from "@tanstack/react-query"
import { CheckIcon, RotateCcwIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { ErrorNote } from "@/components/page"
import { StatusBadge, SyntheticStamp } from "@/components/status"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { clean } from "@/lib/format"
import type { Decision, InvestigationDetail } from "@/lib/types"

const MAX_REVISIONS = 2 // app/graph/routing.py

/** The human in the loop: approve, send back for one more draft, or reject. */
export function DecisionPanel({ detail, onDecided }: { detail: InvestigationDetail; onDecided: () => Promise<void> }) {
  const [reviewer, setReviewer] = useState(() => localStorage.getItem("paintops.reviewer") ?? "")
  const [comment, setComment] = useState("")
  const decide = useMutation({
    mutationFn: (decision: Decision) => api.decide(detail.investigation_id, decision, reviewer.trim(), comment.trim()),
    onSuccess: async () => {
      localStorage.setItem("paintops.reviewer", reviewer.trim())
      setComment("")
      await onDecided()
    },
  })

  const draft = detail.ticket_draft
  const waiting = detail.status === "awaiting_approval"
  const revisionsLeft = MAX_REVISIONS - detail.revision_count

  if (!draft) {
    return (
      <p className="text-sm text-muted-foreground">
        {detail.status === "processing"
          ? "No ticket draft yet. If the policy says action is required, the run drafts one and pauses here."
          : "This investigation did not draft a ticket, so there is nothing to review."}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <article className={waiting ? "tape flex flex-col gap-2 rounded-sm border border-st-wait/60 bg-card p-3" : "flex flex-col gap-2 rounded-sm border border-border bg-card p-3"}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="capitalize">{draft.priority} priority</span>
          <span>{draft.ticket_type.replaceAll("_", " ")}</span>
          {detail.revision_count > 0 && <span className="text-st-wait">revision {detail.revision_count}</span>}
          <SyntheticStamp className="ml-auto" />
        </div>
        <h3 className="text-sm font-semibold">{clean(draft.title)}</h3>
        <pre className="max-h-64 overflow-auto font-sans text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{clean(draft.description)}</pre>
      </article>

      {waiting ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            decide.mutate("approved")
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="reviewer">Reviewer</FieldLabel>
              <Input id="reviewer" value={reviewer} onChange={(e) => setReviewer(e.target.value)} required maxLength={128} autoComplete="name" />
              <FieldDescription>Recorded on the ticket and in the audit log.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="comment">Comment</FieldLabel>
              <Textarea id="comment" value={comment} onChange={(e) => setComment(e.target.value)} rows={3} />
              <FieldDescription>Optional. For a revision, say what the next draft should change.</FieldDescription>
            </Field>
          </FieldGroup>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="lg" disabled={!reviewer.trim() || decide.isPending}>
              {decide.isPending && decide.variables === "approved" ? <Spinner data-icon="inline-start" /> : <CheckIcon data-icon="inline-start" />}
              Approve
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={!reviewer.trim() || decide.isPending || revisionsLeft <= 0}
              onClick={() => decide.mutate("revise")}
            >
              {decide.isPending && decide.variables === "revise" ? <Spinner data-icon="inline-start" /> : <RotateCcwIcon data-icon="inline-start" />}
              Revise
            </Button>
            <Button type="button" variant="destructive" size="lg" disabled={!reviewer.trim() || decide.isPending} onClick={() => decide.mutate("rejected")}>
              {decide.isPending && decide.variables === "rejected" ? <Spinner data-icon="inline-start" /> : <XIcon data-icon="inline-start" />}
              Reject
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {revisionsLeft > 0
              ? `${revisionsLeft} of ${MAX_REVISIONS} revisions left. Approving creates exactly one ticket; rejecting creates none.`
              : "No revisions left: approve or reject."}
          </p>
          {decide.isError && <ErrorNote error={decide.error} />}
        </form>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex items-center gap-2">
            <StatusBadge status={detail.status} />
            {detail.reviewer && <span className="text-muted-foreground">by {detail.reviewer}</span>}
          </div>
          {detail.review_comment && <p className="text-muted-foreground">"{detail.review_comment}"</p>}
          {detail.ticket && (
            <a href="#/tickets" className="text-sm underline underline-offset-4">
              Ticket {detail.ticket.ticket_id}: {clean(detail.ticket.title)}
            </a>
          )}
        </div>
      )}
    </div>
  )
}
