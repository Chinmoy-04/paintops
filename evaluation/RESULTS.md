# Evaluation results

Written by `python evaluation/evaluate.py --mode demo|llm [--judge]`; do not edit by hand.
Each mode is a separate run over the same labelled cases (`test_cases.json`).
SYNTHETIC DATA ONLY: these numbers describe the demo plant, not a real paint shop.

| Metric | demo (`demo_scripted`, equipment over A2A) | demo (`demo_scripted`) | llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) |
|---|---|---|---|
| Cases (valid + invalid) | 40 | 40 | 40 |
| Route accuracy | 100% | 100% | 100% |
| Severity in expected band | 100% | 100% | 92% |
| Specialist plan correct | 100% | 100% | 100% |
| Expected SOP retrieved | 100% | 100% | 47% |
| Citations removed by the citation check | 0 | 0 | — |
| Findings naming a document that does not exist | 0 | 0 | — |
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
| Findings judged (LLM judge) | — | — | 76 |
| Groundedness, judge's mean score (0-1) | — | — | 0.645 |
| Findings the judge scored below 0.5 | — | — | 22 |
| Findings with no factual claim to judge | — | — | 0 |
| Judge gave no valid verdict | — | — | 1 |
| Seconds per case (mean) | 0.82 | 0.55 | 8.84 |
| Seconds per case (max) | 9.28 | 9.44 | 23.86 |

Runs: demo (`demo_scripted`, equipment over A2A) at 2026-12-18T20:41:42+00:00; demo (`demo_scripted`) at 2026-12-18T20:42:34+00:00; llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-18T19:20:36+00:00
