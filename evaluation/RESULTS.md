# Evaluation results

Written by `python evaluation/evaluate.py --mode demo|llm [--judge]`; do not edit by hand.
Each mode is a separate run over the same labelled cases (`test_cases.json`).
SYNTHETIC DATA ONLY: these numbers describe the demo plant, not a real paint shop.

| Metric | demo (`demo_scripted`, equipment over A2A, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | llm (`paintops-ft`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) | llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) |
|---|---|---|---|---|
| Cases (valid + invalid) | 40 | 40 | 40 | 40 |
| Route accuracy | 100% | 100% | 100% | 100% |
| Severity in expected band | 100% | 100% | 97% | 94% |
| Specialist plan correct | 100% | 100% | 100% | 100% |
| Expected SOP retrieved | 100% | 100% | 100% | 89% |
| Citations removed by the citation check | 0 | 0 | 0 | 0 |
| Findings naming a document that does not exist | 0 | 0 | 0 | 0 |
| Specialist runs | 97 | 97 | 139 | 133 |
| Failed findings | 0 | 0 | 0 | 0 |
| Specialist called all its tools | 100% | 100% | 100% | 92% |
| Specialist called no tool | 0 | 0 | 0 | 4 |
| Planted signal found | 100% | 100% | 67% | 89% |
| False alarm (signal where none planted) | 0% | 0% | 4% | 1% |
| False alarm before the critic | 0.0 | 0.0 | 0.4342 | 1.0 |
| Specialists added by the supervisor | 10 | 10 | 52 | 46 |
| Cases with a second round asked by the supervisor | 0 | 0 | 6 | 36 |
| Cases the critic sent back | 0 | 0 | 6 | 36 |
| Findings whose confidence the critic lowered | 0 | 0 | 32 | 88 |
| Findings naming an id no tool returned | 0 | 0 | 0 | 0 |
| Ticket draft complete | 100% | 100% | 100% | 100% |
| Paused for human review | 100% | 100% | 100% | 100% |
| Tickets created without approval | 0 | 0 | 0 | 0 |
| Findings judged (LLM judge) | 97 | 97 | 139 | 129 |
| Groundedness, judge's mean score (0-1) | 0.889 | 0.889 | 0.56 | 0.604 |
| Findings the judge scored below 0.5 | 3 | 3 | 48 | 40 |
| Findings with no factual claim to judge | 27 | 27 | 25 | 0 |
| Judge gave no valid verdict | 7 | 7 | 8 | 5 |
| Seconds per case (mean) | 0.88 | 0.59 | 7.35 | 16.83 |
| Seconds per case (max) | 9.32 | 8.53 | 22.47 | 65.14 |

Runs: demo (`demo_scripted`, equipment over A2A, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-19T11:43:05+00:00; demo (`demo_scripted`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-19T11:51:11+00:00; llm (`paintops-ft`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-20T04:38:42+00:00; llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`, judged by `Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-20T02:01:30+00:00
