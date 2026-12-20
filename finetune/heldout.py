"""Score base vs fine-tuned on the held-out test split (Phase 12). Needs vLLM with the adapter.

The test split was never trained on (finetune/build_dataset.py splits by investigation).
Each example is replayed twice against each model:

1. first turn: system prompt + brief + tools. Did the model call a tool, are the names
   and arguments valid, and how many of the specialist's tools did it ask for?
2. finding: the whole conversation up to the finding request, with the REAL tool results
   (teacher forcing), so both models see exactly the same evidence. Is the JSON a valid
   FindingDraft, how far is its confidence from the reference, does it raise a false
   alarm (reference < 0.5, model >= 0.5) or miss a signal (the reverse), and does every
   number in its evidence appear in the tool results, the brief or the reference finding?
   (The rules compute deltas such as "humidity +19.03%", which no tool returns; a model
   that writes "+9.03%" for the same reading is caught because 9.03 is in none of them.)

    docker compose --profile gpu up -d vllm      # serves the base and "paintops-ft"
    python -m finetune.heldout                   # writes finetune/HELDOUT.md and results
"""

from __future__ import annotations

import argparse
import json
import re
import time
from pathlib import Path
from statistics import mean
from typing import Any

import httpx
from pydantic import ValidationError

from app.graph.specialists.base import _json_object
from app.schemas.finding import FindingDraft

HERE = Path(__file__).resolve().parent
NUMBER = re.compile(r"(?<![\w.])(?<![A-Za-z0-9]-)\d+(?:\.\d+)?(?![\w.])")  # unsigned; not the 03 of BOOTH-03
SIGNAL = 0.5


def chat(client: httpx.Client, model: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None) -> tuple[dict[str, Any], float]:
    """One completion at temperature 0, with arguments sent as JSON strings like ChatOpenAI."""
    wire = []
    for m in messages:
        if m.get("tool_calls"):
            m = {**m, "tool_calls": [
                {**c, "function": {**c["function"], "arguments": json.dumps(c["function"]["arguments"])}} for c in m["tool_calls"]
            ]}
        wire.append(m)
    # No max_tokens, like the app: a cap cuts a rambling reply mid-tag and hides what the
    # model would really have returned.
    body: dict[str, Any] = {"model": model, "messages": wire, "temperature": 0}
    if tools:
        body["tools"] = tools
    started = time.perf_counter()
    reply = client.post("/chat/completions", json=body).raise_for_status().json()
    return reply["choices"][0]["message"], time.perf_counter() - started


def numbers(text: str) -> set[str]:
    return {n.rstrip("0").rstrip(".") if "." in n else n for n in NUMBER.findall(text)}


def score(client: httpx.Client, model: str, row: dict[str, Any]) -> dict[str, Any]:
    messages, tools = row["messages"], row["tools"]
    names = {t["function"]["name"] for t in tools}
    first, first_s = chat(client, model, messages[:2], tools)
    calls = first.get("tool_calls") or []
    args_ok = True
    for call in calls:
        try:
            json.loads(call["function"]["arguments"] or "{}")
        except (ValueError, TypeError):
            args_ok = False
    called = {c["function"]["name"] for c in calls}

    reference = json.loads(messages[-1]["content"])
    reply, finding_s = chat(client, model, messages[:-1], tools)
    text = reply.get("content") or ""
    out: dict[str, Any] = {
        "specialist": row["meta"]["specialist"],
        "has_memory": row["meta"]["memory_lines"] > 0,
        "tool_called": bool(calls),
        "tool_names_valid": bool(calls) and called <= names,
        "tool_args_valid": bool(calls) and args_ok,
        "tool_coverage": len(called & names) / len(names),
        "seconds": round(first_s + finding_s, 2),
    }
    try:
        draft = FindingDraft.model_validate_json(_json_object(text))
    except ValidationError:
        return out | {"finding_valid": False}
    seen = numbers(" ".join(m["content"] for m in messages[:-1] if m["role"] in ("tool", "user")))
    seen |= numbers(" ".join(reference["evidence"]))
    claimed = numbers(" ".join(draft.evidence))
    return out | {
        "finding_valid": True,
        "confidence_error": abs(draft.confidence - reference["confidence"]),
        "false_alarm": reference["confidence"] < SIGNAL <= draft.confidence,
        "missed_signal": draft.confidence < SIGNAL <= reference["confidence"],
        "reference_quiet": reference["confidence"] < SIGNAL,
        "numbers_grounded": claimed <= seen,
    }


def summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    valid = [r for r in rows if r.get("finding_valid")]
    quiet = [r for r in valid if r["reference_quiet"]]
    loud = [r for r in valid if not r["reference_quiet"]]

    def rate(xs: list[bool]) -> float | None:
        return round(sum(xs) / len(xs), 3) if xs else None

    return {
        "examples": len(rows),
        "first_turn_tool_call": rate([r["tool_called"] for r in rows]),
        "tool_names_valid": rate([r["tool_names_valid"] for r in rows]),
        "tool_args_valid": rate([r["tool_args_valid"] for r in rows]),
        "tool_coverage_mean": round(mean(r["tool_coverage"] for r in rows), 3),
        "finding_valid": rate([r["finding_valid"] for r in rows]),
        "confidence_error_mean": round(mean(r["confidence_error"] for r in valid), 3) if valid else None,
        "false_alarm": rate([r["false_alarm"] for r in quiet]),
        "missed_signal": rate([r["missed_signal"] for r in loud]),
        # The first adapter leaned on memory lines; these two show whether a model still does.
        "missed_signal_with_memory": rate([r["missed_signal"] for r in loud if r.get("has_memory")]),
        "missed_signal_without_memory": rate([r["missed_signal"] for r in loud if not r.get("has_memory")]),
        "numbers_grounded": rate([r["numbers_grounded"] for r in valid]),
        "seconds_mean": round(mean(r["seconds"] for r in rows), 2),
    }


LABELS = [
    ("examples", "Held-out examples"),
    ("first_turn_tool_call", "First turn calls a tool"),
    ("tool_names_valid", "Tool names valid"),
    ("tool_args_valid", "Tool arguments valid JSON"),
    ("tool_coverage_mean", "Share of its tools asked for in the first turn"),
    ("finding_valid", "Finding is a valid FindingDraft"),
    ("confidence_error_mean", "Confidence error vs reference (mean)"),
    ("false_alarm", "False alarm (reference < 0.5, model >= 0.5)"),
    ("missed_signal", "Missed signal (reference >= 0.5, model < 0.5)"),
    ("missed_signal_with_memory", "  of which, briefs with memory lines"),
    ("missed_signal_without_memory", "  of which, briefs without memory lines"),
    ("numbers_grounded", "Every number in the evidence is in the tool results or the reference"),
    ("seconds_mean", "Seconds per example (two calls)"),
]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default="http://localhost:8001/v1")
    parser.add_argument("--models", nargs="+", default=["Qwen/Qwen2.5-3B-Instruct-AWQ", "paintops-ft"])
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()
    rows = [json.loads(line) for line in (HERE / "data" / "test.jsonl").read_text(encoding="utf-8").splitlines() if line]
    rows = rows[: args.limit] if args.limit else rows
    results: dict[str, Any] = {}
    with httpx.Client(base_url=args.base_url, timeout=180) as client:
        for model in args.models:
            scored = []
            for n, row in enumerate(rows, start=1):
                scored.append(score(client, model, row))
                if n % 25 == 0:
                    print(f"{model}: {n}/{len(rows)}", flush=True)
            results[model] = {"summary": summary(scored), "rows": scored}
            print(model, json.dumps(results[model]["summary"], indent=2), flush=True)
    if args.limit:
        print("Partial run (--limit): files not written.")
        return
    (HERE / "output").mkdir(exist_ok=True)
    (HERE / "output" / "heldout.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    lines = [
        "# Held-out test split: base vs fine-tuned",
        "",
        "Written by `python -m finetune.heldout`; do not edit by hand. Temperature 0, the same",
        "examples for every model, never trained on. SYNTHETIC DATA ONLY.",
        "",
        "| Metric | " + " | ".join(f"`{m}`" for m in results) + " |",
        "|---|" + "---|" * len(results),
    ]
    for key, label in LABELS:
        cells = [results[m]["summary"].get(key) for m in results]
        lines.append(f"| {label} | " + " | ".join("—" if c is None else str(c) for c in cells) + " |")
    (HERE / "HELDOUT.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("Wrote finetune/HELDOUT.md")


if __name__ == "__main__":
    main()
