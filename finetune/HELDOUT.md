# Held-out test split: base vs fine-tuned

Written by `python -m finetune.heldout`; do not edit by hand. Temperature 0, the same
examples for every model, never trained on. SYNTHETIC DATA ONLY.

| Metric | `Qwen/Qwen2.5-3B-Instruct-AWQ` | `paintops-ft` |
|---|---|---|
| Held-out examples | 148 | 148 |
| First turn calls a tool | 0.284 | 1.0 |
| Tool names valid | 0.284 | 1.0 |
| Tool arguments valid JSON | 0.284 | 1.0 |
| Share of its tools asked for in the first turn | 0.284 | 0.449 |
| Finding is a valid FindingDraft | 1.0 | 1.0 |
| Confidence error vs reference (mean) | 0.391 | 0.132 |
| False alarm (reference < 0.5, model >= 0.5) | 1.0 | 0.308 |
| Missed signal (reference >= 0.5, model < 0.5) | 0.0 | 0.07 |
|   of which, briefs with memory lines | 0.0 | 0.034 |
|   of which, briefs without memory lines | 0.0 | 0.107 |
| Every number in the evidence is in the tool results or the reference | 0.939 | 0.932 |
| Seconds per example (two calls) | 8.08 | 2.92 |
