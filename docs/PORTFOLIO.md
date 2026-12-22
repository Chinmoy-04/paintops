# PaintOps: agents that investigate, a person who decides

A portfolio write-up. All plant data is synthetic; nothing here touches real equipment.

## The problem

A paint shop's cameras flag defects all day. One is usually noise. The same defect coming
back in the same booth is not, and someone has to work out why: the booth's air, its
maintenance, the paint batch, the procedures, what happened last time. That first hour of
looking things up is what PaintOps does. It does not decide.

## What it does

An event arrives, as a label or as a panel image. Up to four specialist agents investigate
in parallel with SQL, retrieval and plant-data tools. A critic checks their claims against
what their tools returned. A Python policy decides whether the case needs action. If it
does, the run drafts a ticket and stops until a person approves it, rejects it or sends it
back. The outcome, with the reviewer's comment, becomes memory for the next case.

`scripts/run_shift.py` plays a whole shift of this on the running stack and checks each
step from the outside, down to the emails and the traces.

## Decisions I would defend

**The model never routes.** Severity, routing and ticket creation are ordinary Python.
All 40 evaluation cases are routed correctly with every model I tried, including one whose
findings were often wrong. A bad model makes the investigation worse, not the process.

**A tool log is evidence, prose is not.** The equipment specialist runs on another
framework (Microsoft Agent Framework, over A2A). PaintOps takes its tool log, validates it
and writes the finding itself. The remote agent's own words are never used.

**Measure, then believe.** The evaluation runs the real graph, not a copy of its rules.
It showed that the real 3B model raised a false alarm in every quiet case. That number led
to the critic, then to fine-tuning.

**Unsure is an answer.** Below 0.9 confidence the vision model does not guess: the image
waits for a person.

## What the numbers say

| | Before | After |
|---|---|---|
| Search for the right procedure (MRR) | 0.61, vectors only | 0.95, full retrieval pipeline |
| False alarms before the critic | 100%, base 3B model | 7%, fine-tuned on the project's own traces |
| Claims supported by tool results (LLM judge) | 0.64, base | 0.84, fine-tuned |
| Planted problems found | 93%, base | 96%, fine-tuned |

The vision model scores 0.985 on 1,050 held-out images. No evaluation run has created a
ticket without approval. Sources: [`evaluation/RESULTS.md`](../evaluation/RESULTS.md),
[`evaluation/RETRIEVAL.md`](../evaluation/RETRIEVAL.md), [`vision/REPORT.md`](../vision/REPORT.md).

These describe a synthetic plant. I planted the problems the agents find and I wrote the
labels, so they compare versions of this system; they do not predict a real paint shop.

## What went wrong, and what it taught me

- **My first fine-tuned model learned to copy.** Its briefs always contained recalled
  memories, so it repeated them instead of reading its tools, and found 0% of the planted
  problems. Leaving the memories out of half the training briefs fixed it.
- **Good retrieval was mostly the query.** Hybrid search alone changed almost nothing.
  Rewriting the agents' vague queries from the event took their MRR from 0.08 to 1.00.
- **The last run still found bugs.** Rehearsing the full shift with the real model, one
  reply rambled for 90 seconds and the equipment check timed out. The graph reported the
  check as missing instead of inventing one, which is the behaviour I had designed for.
  The fix was a cap on reply length.

## Limits

- Synthetic data, one plant, no login or roles.
- A 3B model on a laptop GPU: some findings still state things no tool returned.
- An outcome is remembered but not verified: nobody records whether the fix worked.

## The stack

Python, FastAPI, LangGraph, Microsoft Agent Framework, A2A, Postgres with pgvector, Chroma,
vLLM, PyTorch, ONNX, QLoRA, React, React Three Fiber, n8n, Langfuse, Prometheus, Grafana,
Docker, Kubernetes, Helm, GitHub Actions. How they fit: [`ARCHITECTURE.md`](ARCHITECTURE.md).
