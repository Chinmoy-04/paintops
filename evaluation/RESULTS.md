# Evaluation results

Written by `python evaluation/evaluate.py --mode demo|llm [--judge]`; do not edit by hand.
Each mode is a separate run over the same labelled cases (`test_cases.json`).
SYNTHETIC DATA ONLY: these numbers describe the demo plant, not a real paint shop.

| Metric | demo (`demo_scripted`, equipment over A2A) | demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) |
|---|---|---|---|
| Cases (valid + invalid) | 40 | 40 | 40 |
| Route accuracy | 100% | 100% | 100% |
| Severity in expected band | 100% | 100% | 92% |
| Specialist plan correct | 100% | 100% | 100% |
| Expected SOP retrieved | 100% | 100% | 47% |
| Specialist runs | 87 | 87 | 87 |
| Failed findings | 0 | 0 | 0 |
| Specialist called all its tools | 100% | 100% | 87% |
| Specialist called no tool | 0 | 0 | 11 |
| Planted signal found | 100% | 100% | 85% |
| False alarm (signal where none planted) | 0% | 0% | 100% |
| Findings naming an id no tool returned | 0 | 0 | 0 |
| Ticket draft complete | 100% | 100% | 100% |
| Paused for human review | 100% | 100% | 100% |
| Tickets created without approval | 0 | 0 | 0 |
| Findings judged (LLM judge) | — | 87 | 76 |
| Groundedness, judge's mean score (0-1) | — | 0.904 | 0.645 |
| Findings the judge scored below 0.5 | — | 2 | 22 |
| Findings with no factual claim to judge | — | 33 | 0 |
| Judge gave no valid verdict | — | 2 | 1 |
| Seconds per case (mean) | 0.63 | 0.79 | 8.84 |
| Seconds per case (max) | 0.84 | 1.62 | 23.86 |

Runs: demo (`demo_scripted`, equipment over A2A) at 2026-12-12T22:30:21+00:00; demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-18T19:15:34+00:00; llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-18T19:20:36+00:00
