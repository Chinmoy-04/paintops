# Held-out test split: base vs fine-tuned

Written by `python -m finetune.heldout`; do not edit by hand. Temperature 0, the same
examples for every model, never trained on. SYNTHETIC DATA ONLY.

| Metric | `Qwen/Qwen2.5-3B-Instruct-AWQ` | `paintops-ft` |
|---|---|---|
| Held-out examples | 180 | 180 |
| First turn calls a tool | 0.3 | 1.0 |
| Tool names valid | 0.3 | 1.0 |
| Tool arguments valid JSON | 0.3 | 1.0 |
| Share of its tools asked for in the first turn | 0.28 | 0.426 |
| Finding is a valid FindingDraft | 0.994 | 0.983 |
| Confidence error vs reference (mean) | 0.374 | 0.064 |
| False alarm (reference < 0.5, model >= 0.5) | 1.0 | 0.126 |
| Missed signal (reference >= 0.5, model < 0.5) | 0.0 | 0.0 |
|   of which, briefs with memory lines | 0.0 | 0.0 |
|   of which, briefs without memory lines | 0.0 | 0.0 |
| Every number in the evidence is in the tool results or the reference | 0.95 | 0.932 |
| Seconds per example (two calls) | 5.98 | 3.31 |
