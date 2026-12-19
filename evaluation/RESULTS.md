# Evaluation results

Written by `python evaluation/evaluate.py --mode demo|llm [--judge]`; do not edit by hand.
Each mode is a separate run over the same labelled cases (`test_cases.json`).
SYNTHETIC DATA ONLY: these numbers describe the demo plant, not a real paint shop.

| Metric | demo (`demo_scripted`, equipment over A2A, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) |
|---|---|---|---|
| Cases (valid + invalid) | 40 | 40 | 40 |
| Route accuracy | 100% | 100% | 100% |
| Severity in expected band | 100% | 100% | 86% |
| Specialist plan correct | 100% | 100% | 100% |
| Expected SOP retrieved | 100% | 100% | 86% |
| Citations removed by the citation check | 0 | 0 | 0 |
| Findings naming a document that does not exist | 0 | 0 | 0 |
| Specialist runs | 87 | 87 | 87 |
| Failed findings | 0 | 0 | 0 |
| Specialist called all its tools | 100% | 100% | 94% |
| Specialist called no tool | 0 | 0 | 5 |
| Planted signal found | 100% | 100% | 85% |
| False alarm (signal where none planted) | 0% | 0% | 100% |
| Findings naming an id no tool returned | 0 | 0 | 0 |
| Ticket draft complete | 100% | 100% | 100% |
| Paused for human review | 100% | 100% | 100% |
| Tickets created without approval | 0 | 0 | 0 |
| Findings judged (LLM judge) | 87 | 87 | 82 |
| Groundedness, judge's mean score (0-1) | 0.909 | 0.909 | 0.574 |
| Findings the judge scored below 0.5 | 2 | 2 | 27 |
| Findings with no factual claim to judge | 25 | 25 | 0 |
| Judge gave no valid verdict | 7 | 7 | 5 |
| Seconds per case (mean) | 1.33 | 0.6 | 8.02 |
| Seconds per case (max) | 29.06 | 10.34 | 23.94 |

Runs: demo (`demo_scripted`, equipment over A2A, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-19T08:57:07+00:00; demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-19T09:05:01+00:00; llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-19T09:12:28+00:00
