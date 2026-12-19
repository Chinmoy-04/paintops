"""What PaintOps remembers, and how it is recalled.

Two namespaces in the Store:

- ("paintops", "cases"): one item per finished investigation (key = investigation id):
  the event, the analysis, the outcome, the reviewer's decision, comment and revision
  notes. Searched by meaning across all booths ("similar past cases").
- ("paintops", "known_issues", <booth id>): one item per defect at that booth (key =
  defect type): how often it ended approved, rejected or monitored, and the latest cause.

Only the item's `text` is embedded; the other fields are returned as they are. A fork
(time travel) is a what-if run: it does not write memories, and it never recalls itself.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from langgraph.store.base import BaseStore

CASES = ("paintops", "cases")
# Below this similarity a "similar case" is noise (measured on the demo cases: same
# defect at another booth scores about 0.6-0.8, an unrelated defect about 0.2-0.4).
MIN_SCORE = 0.5
RECALL_LIMIT = 3


def known_issues_ns(booth_id: str) -> tuple[str, ...]:
    return ("paintops", "known_issues", booth_id)


def event_query(event: dict[str, Any]) -> str:
    """The text a new event is compared with (same words as a stored case's first line)."""
    return f"{str(event.get('defect_type', '')).replace('_', ' ')} at {event.get('booth_id')} on {event.get('production_line')}"


def _outcome(state: dict[str, Any]) -> str:
    if state.get("ticket_id"):
        return "approved"
    if state.get("approval_status") == "rejected" or state.get("reviewer"):
        return "rejected"
    return "monitored"


def case_memory(state: dict[str, Any]) -> dict[str, Any]:
    """The memory item for a finished investigation."""
    event = state.get("event") or {}
    analysis = state.get("analysis") or {}
    outcome = _outcome(state)
    notes = list(state.get("revision_notes") or [])
    comment = state.get("review_comment") or ""
    title = (state.get("ticket_draft") or {}).get("title")
    lines = [
        event_query(event) + ".",
        f"Suspected cause: {analysis.get('suspected_cause', 'not analysed')}",
        f"Severity {state.get('severity')}, route {state.get('route')}, outcome {outcome}.",
    ]
    if comment:
        lines.append(f"Reviewer comment: {comment}")
    if notes:
        lines.append("Revision notes: " + " | ".join(notes))
    return {
        "text": " ".join(lines),
        "investigation_id": state.get("investigation_id"),
        "event_id": event.get("event_id"),
        "event_time": event.get("timestamp"),
        "booth_id": event.get("booth_id"),
        "production_line": event.get("production_line"),
        "defect_type": event.get("defect_type"),
        "severity": state.get("severity"),
        "route": state.get("route"),
        "outcome": outcome,
        "suspected_cause": analysis.get("suspected_cause"),
        "reviewer": state.get("reviewer"),
        "review_comment": comment or None,
        "revision_notes": notes,
        "ticket_id": state.get("ticket_id"),
        "ticket_title": title,
        "findings": [
            {"specialist": f["specialist"], "hypothesis": f["hypothesis"], "confidence": f["confidence"]}
            for f in latest_findings(state.get("findings") or [])
            if f.get("status") == "ok"
        ],
        "recorded_at": datetime.now(UTC).isoformat(),
    }


def _useful(finding: dict[str, Any]) -> int:
    if finding.get("status") != "ok":
        return 0
    return 2 if finding.get("tool_calls") else 1


def latest_findings(findings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One finding per specialist. A send-back round appends a newer finding; it replaces
    the earlier one unless it is worse (failed, or no tool called where the earlier one
    called tools): a second round can add evidence, never erase it."""
    latest: dict[str, dict[str, Any]] = {}
    for f in findings:
        prev = latest.get(f["specialist"])
        if prev is None or _useful(f) >= _useful(prev):
            latest[f["specialist"]] = f
    return [latest[name] for name in sorted(latest)]


def remember_outcome(store: BaseStore | None, state: dict[str, Any]) -> dict[str, Any] | None:
    """Write the case and update the booth's known issue. Returns the case (None if skipped)."""
    if store is None or state.get("fork_of") or not state.get("investigation_id"):
        return None
    case = case_memory(state)
    store.put(CASES, str(case["investigation_id"]), case)

    booth, defect = case["booth_id"], case["defect_type"]
    if booth and defect:
        ns = known_issues_ns(str(booth))
        old = store.get(ns, str(defect))
        issue = dict(old.value) if old else {"booth_id": booth, "defect_type": defect, "approved": 0, "rejected": 0, "monitored": 0, "cases": []}
        issue[case["outcome"]] = int(issue.get(case["outcome"], 0)) + 1
        issue["cases"] = [*issue.get("cases", []), case["investigation_id"]][-5:]
        issue["last_outcome"] = case["outcome"]
        issue["last_cause"] = case["suspected_cause"]
        issue["last_ticket_id"] = case["ticket_id"] or issue.get("last_ticket_id")
        issue["updated_at"] = case["recorded_at"]
        issue["text"] = (
            f"{str(defect).replace('_', ' ')} at {booth}: approved {issue['approved']}, "
            f"rejected {issue['rejected']}, monitored {issue['monitored']}. "
            f"Latest cause: {issue['last_cause']}"
        )
        store.put(ns, str(defect), issue, index=False)  # read by key, not searched
    return case


def recall_similar(
    store: BaseStore | None,
    event: dict[str, Any],
    *,
    exclude: str | None = None,
    query: str | None = None,
    limit: int = RECALL_LIMIT,
) -> list[dict[str, Any]]:
    """Past cases most like this event, best first, above MIN_SCORE."""
    if store is None:
        return []
    hits = store.search(CASES, query=query or event_query(event), limit=limit + 1)
    out = []
    for hit in hits:
        if hit.key == exclude or (hit.score or 0) < MIN_SCORE:
            continue
        v = hit.value
        out.append(
            {
                "investigation_id": hit.key,
                "score": round(float(hit.score or 0), 3),
                "booth_id": v.get("booth_id"),
                "defect_type": v.get("defect_type"),
                "outcome": v.get("outcome"),
                "severity": v.get("severity"),
                "suspected_cause": v.get("suspected_cause"),
                "review_comment": v.get("review_comment"),
                "revision_notes": v.get("revision_notes") or [],
                "ticket_id": v.get("ticket_id"),
            }
        )
    return out[:limit]


def known_issues(store: BaseStore | None, booth_id: str) -> list[dict[str, Any]]:
    if store is None or not booth_id:
        return []
    return [item.value for item in store.search(known_issues_ns(booth_id), limit=20)]


def recall(store: BaseStore | None, state: dict[str, Any]) -> dict[str, Any]:
    """Everything the investigation starts with: similar cases and the booth's known issues."""
    event = state.get("event") or {}
    own = state.get("fork_of") or state.get("investigation_id")
    return {
        "similar_cases": recall_similar(store, event, exclude=own),
        "known_issues": known_issues(store, str(event.get("booth_id") or "")),
    }


def brief_lines(memories: dict[str, Any] | None) -> list[str]:
    """Memory as short lines for a specialist's brief (the model reads these)."""
    if not memories:
        return []
    lines = [
        f"Past case {c['investigation_id'][:8]} ({c['defect_type']} at {c['booth_id']}, similarity {c['score']}): "
        f"outcome {c['outcome']}; cause then: {c['suspected_cause']}"
        + (f"; reviewer said: {c['review_comment']}" if c.get("review_comment") else "")
        for c in memories.get("similar_cases") or []
    ]
    lines += [f"Known issue: {i['text']}" for i in memories.get("known_issues") or []]
    return lines
