# Evaluation results

Written by `python evaluation/evaluate.py --mode demo|llm`; do not edit by hand.
Each mode is a separate run over the same labelled cases (`test_cases.json`).
SYNTHETIC DATA ONLY: these numbers describe the demo plant, not a real paint shop.

| Metric | demo (`demo_scripted`, equipment over A2A) | demo (`demo_scripted`) | llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`) |
|---|---|---|---|
| Cases (valid + invalid) | 40 | 40 | 40 |
| Route accuracy | 100% | 100% | 100% |
| Severity in expected band | 100% | 100% | 94% |
| Specialist plan correct | 100% | 100% | 100% |
| Expected SOP retrieved | 100% | 100% | 47% |
| Specialist runs | 87 | 87 | 87 |
| Failed findings | 0 | 0 | 0 |
| Specialist called all its tools | 100% | 100% | 87% |
| Specialist called no tool | 0 | 0 | 11 |
| Planted signal found | 100% | 100% | 93% |
| False alarm (signal where none planted) | 0% | 0% | 100% |
| Findings naming an id no tool returned | 0 | 0 | 0 |
| Ticket draft complete | 100% | 100% | 100% |
| Paused for human review | 100% | 100% | 100% |
| Tickets created without approval | 0 | 0 | 0 |
| Seconds per case (mean) | 0.63 | 0.68 | 8.36 |
| Seconds per case (max) | 0.84 | 1.3 | 21.53 |

Runs: demo (`demo_scripted`, equipment over A2A) at 2026-12-12T22:30:21+00:00; demo (`demo_scripted`) at 2026-12-12T22:31:09+00:00; llm (`Qwen/Qwen2.5-3B-Instruct-AWQ`) at 2026-12-11T18:42:47+00:00
