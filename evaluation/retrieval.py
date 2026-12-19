"""Measure retrieval: what each Phase 9 technique adds, one switched on at a time.

    python evaluation/retrieval.py

Cases: `retrieval_cases.json` (agent-style generic queries with event context, specific
questions, and multi-hop graph cases). For each configuration, from the Phase 1-8
baseline (vectors on the raw query) to the full pipeline:

  recall@3, recall@5   share of the relevant documents in the top 3 / top 5
  MRR                  mean of 1 / rank of the first relevant document
  citation accuracy    share of the top 3 (what a ticket would cite) that is relevant,
                       before and after the citation check (citations.py)
  context recall       the case's answer phrase is in the returned text of the top 3

Graph cases compare plain retrieval ("<defect> <entity>", full pipeline, top 5) with
`graph_lookup` (the documents about the defect it links to the entity).

Writes `evaluation/results/retrieval/ablation.json` and `evaluation/RETRIEVAL.md`.
SYNTHETIC DATA ONLY.
"""

from __future__ import annotations

import json
import os
import sys
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path
from statistics import mean
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
HERE = Path(__file__).resolve().parent
OUT_DIR = HERE / "results" / "retrieval"
EVAL_DB = ROOT / "data" / "eval" / "retrieval.db"

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def load_cases(path: Path | None = None) -> list[dict[str, Any]]:
    return json.loads((path or HERE / "retrieval_cases.json").read_text(encoding="utf-8"))["cases"]


def configurations() -> list[tuple[str, Any]]:
    """Cumulative: each row adds one technique to the row above."""
    from app.rag.pipeline import BASELINE, RetrievalConfig

    return [
        ("1. vectors, raw query (Phases 1-8)", BASELINE),
        ("2. + BM25, rank fusion (hybrid)", RetrievalConfig(rewrite=False, filters=False, rerank=False, parent=False)),
        ("3. + query rewriting", RetrievalConfig(filters=False, rerank=False, parent=False)),
        ("4. + metadata filters", RetrievalConfig(rerank=False, parent=False)),
        ("5. + cross-encoder reranker", RetrievalConfig(parent=False)),
        ("6. + parent-document expansion (full)", RetrievalConfig()),
        ("BM25 alone (reference)", RetrievalConfig(vector=False, rewrite=False, filters=False, rerank=False, parent=False)),
    ]


def booth_type_of(booth_id: str | None) -> str | None:
    from app.database.seed import all_booths

    return next((t for b, _, t in all_booths() if b == booth_id), None)


def score_retrieval(case: dict[str, Any], results: list[dict[str, Any]]) -> dict[str, Any]:
    from app.rag.citations import check_citations

    ids = [r["doc_id"] for r in results]
    relevant = set(case["relevant"])
    first = next((i for i, d in enumerate(ids, start=1) if d in relevant), None)
    cited = results[:3]
    kept, flags = check_citations(cited, case.get("defect"))
    row = {
        "id": case["id"],
        "kind": case["kind"],
        "top5": ids,
        "recall@3": len(relevant & set(ids[:3])) / len(relevant),
        "recall@5": len(relevant & set(ids[:5])) / len(relevant),
        "rr": 1 / first if first else 0.0,
        "citation_accuracy": sum(r["doc_id"] in relevant for r in cited) / len(cited) if cited else 0.0,
        "citation_accuracy_checked": sum(r["doc_id"] in relevant for r in kept) / len(kept) if kept else None,
        "citations_removed": sum(f["removed"] for f in flags),
        # A case with one relevant document can score at most 1/3: the ceiling says so.
        "citation_ceiling": min(3, len(relevant)) / 3,
        "context_chars": sum(len(r["text"]) for r in cited),
    }
    if case.get("answer"):
        context = " ".join(r["text"] for r in cited).lower()
        row["answer_in_context"] = case["answer"].lower() in context
    return row


def run_config(config: Any, cases: list[dict[str, Any]]) -> dict[str, Any]:
    from app.rag.pipeline import search

    rows = []
    for case in cases:
        res = search(
            case["query"],
            defect=case.get("defect"),
            booth_type=booth_type_of(case.get("booth_id")),
            telemetry=case.get("telemetry"),
            top_k=5,
            config=config,
        )
        rows.append(score_retrieval(case, res.results))
    return {"summary": summarise(rows), "cases": rows}


def summarise(rows: list[dict[str, Any]]) -> dict[str, Any]:
    checked = [r["citation_accuracy_checked"] for r in rows if r["citation_accuracy_checked"] is not None]
    answers = [r["answer_in_context"] for r in rows if "answer_in_context" in r]
    out = {
        "cases": len(rows),
        "recall@3": round(mean(r["recall@3"] for r in rows), 3),
        "recall@5": round(mean(r["recall@5"] for r in rows), 3),
        "mrr": round(mean(r["rr"] for r in rows), 3),
        "citation_accuracy": round(mean(r["citation_accuracy"] for r in rows), 3),
        "citation_accuracy_checked": round(mean(checked), 3) if checked else None,
        "citations_removed": sum(r["citations_removed"] for r in rows),
        "citation_ceiling": round(mean(r["citation_ceiling"] for r in rows), 3),
        "context_chars": round(mean(r["context_chars"] for r in rows)),
        "context_recall": round(sum(answers) / len(answers), 3) if answers else None,
    }
    for kind in sorted({r["kind"] for r in rows}):
        sub = [r for r in rows if r["kind"] == kind]
        out[f"mrr_{kind}"] = round(mean(r["rr"] for r in sub), 3)
        out[f"recall@3_{kind}"] = round(mean(r["recall@3"] for r in sub), 3)
    return out


def run_graph_cases(cases: list[dict[str, Any]]) -> dict[str, Any]:
    """Plain retrieval vs graph_lookup on the multi-hop cases (needs the seeded plant)."""
    from app.config import get_settings
    from app.database.seed import seed_plant
    from app.database.session import get_session_factory, init_db, reset_engine
    from app.rag.graph import graph_lookup
    from app.rag.pipeline import search
    from app.rag.query import DEFECT_TERMS

    get_settings.cache_clear()
    reset_engine()
    init_db()
    rows = []
    with get_session_factory()() as session:
        seed_plant(session)
        session.commit()
        for case in cases:
            relevant = set(case["relevant"])
            plain = [r["doc_id"] for r in search(
                f"{DEFECT_TERMS[case['defect']]} {case['entity']}", defect=case["defect"], top_k=5
            ).results]
            out = graph_lookup(session, case["entity"], defect=case["defect"])
            linked = [d["doc_id"] for d in out["related_documents"] if d["matches_defect"] and d["doc_type"] == "incident"]
            rows.append({
                "id": case["id"],
                "entity": case["entity"],
                "plain_top5": plain,
                "graph_incidents": linked,
                "plain_recall": len(relevant & set(plain)) / len(relevant),
                "graph_recall": len(relevant & set(linked)) / len(relevant),
                "graph_precision": len(relevant & set(linked)) / len(linked) if linked else None,
                "paths": {d["doc_id"]: d["path"] for d in out["related_documents"] if d["doc_id"] in relevant},
            })
    precisions = [r["graph_precision"] for r in rows if r["graph_precision"] is not None]
    return {
        "summary": {
            "cases": len(rows),
            "plain_retrieval_recall@5": round(mean(r["plain_recall"] for r in rows), 3),
            "graph_lookup_recall": round(mean(r["graph_recall"] for r in rows), 3),
            "graph_lookup_precision": round(mean(precisions), 3) if precisions else None,
        },
        "cases": rows,
    }


def evaluate(cases: list[dict[str, Any]]) -> dict[str, Any]:
    from app.rag.index import build_sop_index

    build_sop_index()
    retrieval_cases = [c for c in cases if c["kind"] != "graph"]
    graph_cases = [c for c in cases if c["kind"] == "graph"]
    configs = []
    for name, config in configurations():
        result = run_config(config, retrieval_cases)
        configs.append({"name": name, "config": asdict(config), **result})
        s = result["summary"]
        print(f"{name:<42} R@3 {s['recall@3']:.2f}  R@5 {s['recall@5']:.2f}  MRR {s['mrr']:.2f}  "
              f"cite {s['citation_accuracy']:.2f}  ctx {s['context_recall']}", flush=True)
    graph = run_graph_cases(graph_cases) if graph_cases else None
    return {"ran_at": datetime.now(UTC).replace(microsecond=0).isoformat(), "configs": configs, "graph": graph}


def write_report(result: dict[str, Any]) -> Path:
    pct = lambda v: "—" if v is None else f"{v:.0%}"  # noqa: E731
    lines = [
        "# Retrieval evaluation (Phase 9)",
        "",
        "Written by `python evaluation/retrieval.py`; do not edit by hand. Cases: "
        "`retrieval_cases.json`. Each row adds one technique to the row above. "
        "SYNTHETIC DATA ONLY.",
        "",
        "| Configuration | Recall@3 | Recall@5 | MRR | MRR, agent queries | MRR, questions | "
        "Citation accuracy | after citation check | Citations removed | Context recall | Context chars (top 3) |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for c in result["configs"]:
        s = c["summary"]
        lines.append(
            f"| {c['name']} | {pct(s['recall@3'])} | {pct(s['recall@5'])} | {s['mrr']:.2f} | "
            f"{s.get('mrr_agent', 0):.2f} | {s.get('mrr_question', 0):.2f} | {pct(s['citation_accuracy'])} | "
            f"{pct(s['citation_accuracy_checked'])} | {s['citations_removed']} | {pct(s['context_recall'])} | {s['context_chars']} |"
        )
    lines += [
        "",
        "- *Recall@k*: share of a case's relevant documents in the top k. *MRR*: mean of 1/rank of the "
        "first relevant one. *Citation accuracy*: share of the top 3 (what a ticket cites) that is "
        "relevant; *after citation check*: the same after `check_citations` removed documents that do "
        "not address the defect. *Context recall*: the case's answer phrase is in the text returned "
        "for the top 3 (chunk, or its whole section with parent expansion).",
        f"- Citation accuracy cannot reach 100%: many cases have fewer than 3 relevant documents. "
        f"The best possible score here is {pct(result['configs'][0]['summary']['citation_ceiling'])}.",
    ]
    if result.get("graph"):
        g = result["graph"]["summary"]
        lines += [
            "",
            "## Multi-hop questions: plain retrieval vs the knowledge graph",
            "",
            "| | Recall |",
            "|---|---|",
            f"| Plain retrieval (`<defect words> <entity>`, top 5) | {pct(g['plain_retrieval_recall@5'])} |",
            f"| `graph_lookup` (incidents about the defect linked to the entity) | {pct(g['graph_lookup_recall'])} |",
            "",
            f"`graph_lookup` precision: {pct(g['graph_lookup_precision'])} ({g['cases']} cases).",
            "",
        ]
        for r in result["graph"]["cases"]:
            for doc_id, path in r["paths"].items():
                lines.append(f"- {r['id']} {r['entity']} → {doc_id}: {' ; '.join(path)}")
    lines += ["", f"Run at {result['ran_at']}.", ""]
    out = HERE / "RETRIEVAL.md"
    out.write_text("\n".join(lines), encoding="utf-8")
    return out


def main() -> None:
    os.environ["DATABASE_URL"] = f"sqlite:///{EVAL_DB.as_posix()}"
    EVAL_DB.parent.mkdir(parents=True, exist_ok=True)
    if EVAL_DB.exists():
        EVAL_DB.unlink()
    result = evaluate(load_cases())
    if result["graph"]:
        print(json.dumps(result["graph"]["summary"], indent=2))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "ablation.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"Wrote {(OUT_DIR / 'ablation.json').relative_to(ROOT)} and {write_report(result).relative_to(ROOT)}")


if __name__ == "__main__":
    main()
