# Evaluation results

Written by `python evaluation/evaluate.py --mode demo|llm [--judge]`; do not edit by hand.
Each mode is a separate run over the same labelled cases (`test_cases.json`).
SYNTHETIC DATA ONLY: these numbers describe the demo plant, not a real paint shop.

| Metric | demo (`demo_scripted`, equipment over A2A, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | llm (`paintops-ft`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) |
|---|---|---|---|---|
| Cases (valid + invalid) | 40 | 40 | 40 | 40 |
| Route accuracy | 100% | 100% | 100% | 100% |
| Severity in expected band | 100% | 100% | 97% | 100% |
| Specialist plan correct | 100% | 100% | 100% | 100% |
| Expected SOP retrieved | 100% | 100% | 100% | 92% |
| Citations removed by the citation check | 0 | 0 | 0 | 0 |
| Findings naming a document that does not exist | 0 | 0 | 0 | 0 |
| Specialist runs | 97 | 97 | 133 | 133 |
| Failed findings | 0 | 0 | 0 | 0 |
| Specialist called all its tools | 100% | 100% | 100% | 94% |
| Specialist called no tool | 0 | 0 | 0 | 3 |
| Planted signal found | 100% | 100% | 96% | 93% |
| False alarm (signal where none planted) | 0% | 0% | 1% | 1% |
| False alarm before the critic | 0.0 | 0.0 | 0.0714 | 1.0 |
| Specialists added by the supervisor | 10 | 10 | 46 | 46 |
| Cases with a second round asked by the supervisor | 0 | 0 | 36 | 36 |
| Cases the critic sent back | 0 | 0 | 36 | 36 |
| Findings whose confidence the critic lowered | 0 | 0 | 20 | 88 |
| Findings naming an id no tool returned | 0 | 0 | 0 | 0 |
| Ticket draft complete | 100% | 100% | 100% | 100% |
| Paused for human review | 100% | 100% | 100% | 100% |
| Tickets created without approval | 0 | 0 | 0 | 0 |
| Findings judged (LLM judge) | 97 | 97 | 133 | 130 |
| Groundedness, judge's mean score (0-1) | 0.889 | 0.88 | 0.844 | 0.643 |
| Findings the judge scored below 0.5 | 3 | 3 | 8 | 35 |
| Findings with no factual claim to judge | 27 | 27 | 33 | 0 |
| Judge gave no valid verdict | 7 | 6 | 3 | 5 |
| Seconds per case (mean) | 0.88 | 0.59 | 11.24 | 15.31 |
| Seconds per case (max) | 9.32 | 9.21 | 20.48 | 23.38 |

Runs: demo (`demo_scripted`, equipment over A2A, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-19T11:43:05+00:00; demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-21T03:23:24+00:00; llm (`paintops-ft`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-21T03:11:28+00:00; llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-21T02:56:10+00:00
