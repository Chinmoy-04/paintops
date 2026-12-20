"""Build the fine-tuning dataset from stored investigations (Phase 12).

Reads a running PaintOps API (no database access) and turns every specialist finding of
an accepted investigation into one chat example, exactly as the specialist saw it:

    system     the specialist's system prompt
    user       the brief: event, recurrence count, lines from long-term memory
    assistant  one tool call            } as many rounds as the specialist made
    tool       its result (JSON)        }
    assistant  "Finished gathering evidence."
    user       FINDING_REQUEST (the request for the finding as JSON)
    assistant  {"hypothesis": ..., "confidence": ..., "evidence": [...]}

Which investigations count (agreed in the Phase 12 chat):
- status `approved` (a ticket was approved) or `monitored` (no ticket was needed);
- findings written in demo mode (provider `demo_scripted`, or `a2a:demo_scripted` for the
  equipment specialist over A2A): the hypothesis,
  confidence and evidence come from the specialist's rules over the real tool results,
  so they never state a fact no tool returned;
- findings with status `ok`, not lowered by the critic, and with every tool called;
- not near an evaluation case (same booth, within 30 minutes), so the suite stays unseen.

Splits are by investigation (all the specialists of one event go to the same split), by
a hash of the event id: 80% train, 10% validation, 10% test.

Memory lines are left out of half the briefs (by a hash of investigation and specialist).
The first adapter was trained with memory in every brief and learned to copy the past
cases' causes instead of reading the tool results: with the memory removed, it kept 9
of 24 signals (23 of 24 with it). The reference finding depends on the tool results only,
so dropping the memory changes no label; and a fresh plant has no memory at all.

    python -m finetune.build_dataset            # writes finetune/data/*.jsonl and stats.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import tempfile
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx

DATA_DIR = Path(__file__).resolve().parent / "data"
ACCEPTED = ("approved", "monitored")
# The equipment specialist over A2A (Phase 7A) labels its findings "a2a:<provider>".
DEMO_PROVIDERS = ("demo_scripted", "a2a:demo_scripted")
FINAL_TEXT = "Finished gathering evidence."
MAX_EVIDENCE = 8  # FindingDraft allows 1 to 8 evidence lines


def _configure() -> None:
    """The tool factories open a database session; a throwaway SQLite file is enough to
    read their names, descriptions and argument schemas."""
    path = Path(tempfile.gettempdir()) / "paintops-finetune-schemas.db"
    os.environ["DATABASE_URL"] = f"sqlite:///{path.as_posix()}"
    os.environ["DEMO_MODE"] = "true"
    from app.config import get_settings
    from app.database.session import init_db, reset_engine

    get_settings.cache_clear()
    reset_engine()
    init_db()


def split_of(event_id: str) -> str:
    bucket = int(hashlib.sha256(event_id.encode()).hexdigest(), 16) % 10
    return "test" if bucket == 0 else "val" if bucket == 1 else "train"


def tool_schemas(specialist: str, event: dict[str, Any]) -> list[dict[str, Any]]:
    """The tools in OpenAI format, as ChatOpenAI.bind_tools sends them to vLLM."""
    from langchain_core.utils.function_calling import convert_to_openai_tool

    from app.graph.specialists import SPECS

    return [convert_to_openai_tool(t) for t in SPECS[specialist].make_tools(event)]


def keeps_memory(investigation_id: str, specialist: str) -> bool:
    """Half the examples keep their memory lines, the other half get none."""
    return int(hashlib.sha256(f"{investigation_id}:{specialist}".encode()).hexdigest(), 16) % 2 == 0


def example(finding: dict[str, Any], agent: dict[str, Any]) -> dict[str, Any]:
    """One chat example in OpenAI message format (tool-call arguments as objects)."""
    from app.graph.specialists import SPECS
    from app.graph.specialists.base import FINDING_REQUEST, _brief
    from app.memory.cases import brief_lines

    specialist, event = finding["specialist"], agent["event"]
    memory = brief_lines(agent.get("memories")) if keeps_memory(agent["investigation_id"], specialist) else []
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": SPECS[specialist].system_prompt},
        {"role": "user", "content": _brief(event, int(agent.get("recurrence_count") or 0), memory)},
    ]
    for i, call in enumerate(finding["tool_calls"]):
        call_id = f"call_{i}_{call['name']}"
        messages.append({
            "role": "assistant",
            "content": "",
            "tool_calls": [{"id": call_id, "type": "function", "function": {"name": call["name"], "arguments": call["args"]}}],
        })
        messages.append({"role": "tool", "tool_call_id": call_id, "name": call["name"], "content": json.dumps(call["result"], default=str)})
    evidence = [e for e in finding["evidence"] if not e.startswith("Not checked:")][:MAX_EVIDENCE]
    target = {"hypothesis": finding["hypothesis"], "confidence": finding["confidence"], "evidence": evidence}
    messages += [
        {"role": "assistant", "content": FINAL_TEXT},
        {"role": "user", "content": FINDING_REQUEST},
        {"role": "assistant", "content": json.dumps(target, ensure_ascii=False)},
    ]
    return {
        "messages": messages,
        "tools": tool_schemas(specialist, event),
        "meta": {
            "investigation_id": agent["investigation_id"],
            "event_id": event["event_id"],
            "specialist": specialist,
            "booth_id": event["booth_id"],
            "defect_type": event["defect_type"],
            "status": agent["status"],
            "memory_lines": len(memory),
            "evidence_cut": len([e for e in finding["evidence"] if not e.startswith("Not checked:")]) > MAX_EVIDENCE,
        },
    }


def skip_reason(finding: dict[str, Any]) -> str | None:
    from app.graph.specialists import SPECS

    if finding.get("provider") not in DEMO_PROVIDERS:
        return "not demo mode"
    if finding.get("status") != "ok":
        return "failed finding"
    if finding.get("critic_note"):
        return "lowered by the critic"
    called = {c["name"] for c in finding.get("tool_calls") or []}
    expected = {s["name"] for s in SPECS[finding["specialist"]].demo_script({"booth_id": "B", "defect_type": "d"})}
    if not expected <= called:
        return "tool not called"
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--api", default=os.environ.get("PAINTOPS_API_URL", "http://localhost:8000"))
    args = parser.parse_args()
    _configure()
    from finetune.collect import EVAL_GUARD, eval_times

    guard = eval_times()
    rows: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": []}
    skipped: Counter[str] = Counter()
    investigations: Counter[str] = Counter()
    with httpx.Client(base_url=args.api, timeout=60) as client:
        summaries = [s for status in ACCEPTED for s in client.get("/api/investigations", params={"status": status, "limit": 2000}).raise_for_status().json()]
        for summary in summaries:
            iid = summary["investigation_id"]
            detail = client.get(f"/api/investigations/{iid}").raise_for_status().json()
            agent = client.get(f"/api/investigations/{iid}/agent").raise_for_status().json()
            event = agent.get("event") or {}
            ts = datetime.fromisoformat(str(event.get("timestamp")).replace("Z", "+00:00")).replace(tzinfo=None)
            if any(abs(ts - t) <= EVAL_GUARD for t in guard.get(event.get("booth_id"), [])):
                skipped["near an evaluation case"] += len(detail["findings"])
                continue
            agent |= {"investigation_id": iid, "status": detail["status"]}
            split = split_of(event["event_id"])
            kept = 0
            # A specialist the critic sent back saw its notes in a second brief; not rebuilt here.
            sent_back = (agent.get("critique") or {}).get("send_back") or {}
            for finding in detail["findings"]:
                if finding["specialist"] in sent_back:
                    skipped["sent back by the critic"] += 1
                    continue
                if reason := skip_reason(finding):
                    skipped[reason] += 1
                    continue
                rows[split].append(example(finding, agent))
                kept += 1
            if kept:
                investigations[split] += 1

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for split, items in rows.items():
        with (DATA_DIR / f"{split}.jsonl").open("w", encoding="utf-8") as f:
            for item in items:
                f.write(json.dumps(item, ensure_ascii=False) + "\n")
    every = [r["meta"] for items in rows.values() for r in items]
    stats = {
        "investigations": dict(investigations),
        "examples": {split: len(items) for split, items in rows.items()},
        "by_specialist": dict(Counter(m["specialist"] for m in every)),
        "by_status": dict(Counter(m["status"] for m in every)),
        "by_defect": dict(Counter(m["defect_type"] for m in every)),
        "by_booth": dict(sorted(Counter(m["booth_id"] for m in every).items())),
        "with_memory_lines": sum(m["memory_lines"] > 0 for m in every),
        "evidence_cut_to_8": sum(m["evidence_cut"] for m in every),
        "skipped_findings": dict(skipped),
    }
    (DATA_DIR / "stats.json").write_text(json.dumps(stats, indent=2), encoding="utf-8")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
