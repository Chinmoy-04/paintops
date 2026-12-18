# Retrieval evaluation (Phase 9)

Written by `python evaluation/retrieval.py`; do not edit by hand. Cases: `retrieval_cases.json`. Each row adds one technique to the row above. SYNTHETIC DATA ONLY.

| Configuration | Recall@3 | Recall@5 | MRR | MRR, agent queries | MRR, questions | Citation accuracy | after citation check | Citations removed | Context recall | Context chars (top 3) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1. vectors, raw query (Phases 1-8) | 58% | 60% | 0.61 | 0.08 | 0.91 | 32% | 35% | 18 | 65% | 508 |
| 2. + BM25, rank fusion (hybrid) | 57% | 62% | 0.60 | 0.09 | 0.89 | 32% | 34% | 17 | 65% | 478 |
| 3. + query rewriting | 77% | 90% | 0.89 | 1.00 | 0.82 | 62% | 62% | 0 | 65% | 493 |
| 4. + metadata filters | 78% | 90% | 0.89 | 1.00 | 0.82 | 63% | 63% | 0 | 65% | 503 |
| 5. + cross-encoder reranker | 82% | 92% | 0.95 | 1.00 | 0.92 | 64% | 64% | 0 | 80% | 565 |
| 6. + parent-document expansion (full) | 82% | 92% | 0.95 | 1.00 | 0.92 | 64% | 64% | 0 | 90% | 755 |
| BM25 alone (reference) | 58% | 65% | 0.64 | 0.12 | 0.93 | 31% | 32% | 18 | 65% | 454 |

- *Recall@k*: share of a case's relevant documents in the top k. *MRR*: mean of 1/rank of the first relevant one. *Citation accuracy*: share of the top 3 (what a ticket cites) that is relevant; *after citation check*: the same after `check_citations` removed documents that do not address the defect. *Context recall*: the case's answer phrase is in the text returned for the top 3 (chunk, or its whole section with parent expansion).
- Citation accuracy cannot reach 100%: many cases have fewer than 3 relevant documents. The best possible score here is 72%.

## Multi-hop questions: plain retrieval vs the knowledge graph

| | Recall |
|---|---|
| Plain retrieval (`<defect words> <entity>`, top 5) | 62% |
| `graph_lookup` (incidents about the defect linked to the entity) | 100% |

`graph_lookup` precision: 94% (8 cases).

- G01 BOOTH-05 → INC-PAINT-007: INC-PAINT-007 --involved--> BOOTH-05
- G01 BOOTH-05 → INC-PAINT-002: BC-SILVER-455-L02-A --used_in--> BOOTH-05 ; BC-SILVER-455-L02-A --of_material--> BC-SILVER-455 ; INC-PAINT-002 --involved--> BC-SILVER-455
- G02 BOOTH-03 → INC-PAINT-001: INC-PAINT-001 --involved--> BOOTH-03
- G03 BOOTH-07 → INC-PAINT-003: INC-PAINT-003 --involved--> BOOTH-07
- G04 BOOTH-06 → INC-PAINT-007: INC-PAINT-007 --involved--> BOOTH-06
- G05 BC-SILVER-455-L02-B → INC-PAINT-002: BC-SILVER-455-L02-B --of_material--> BC-SILVER-455 ; INC-PAINT-002 --involved--> BC-SILVER-455
- G06 BOOTH-09 → INC-PAINT-005: INC-PAINT-005 --involved--> BOOTH-09
- G07 BOOTH-04 → INC-PAINT-006: INC-PAINT-006 --involved--> BOOTH-04
- G08 BOOTH-01 → INC-PAINT-008: INC-PAINT-008 --involved--> BOOTH-01

Run at 2026-12-18T20:57:34+00:00.
