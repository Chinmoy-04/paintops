---
doc_id: TSG-PAINT-006
doc_type: troubleshooting
defects: uneven_coverage
booth_types: all
equipment: spray_nozzle
---

# TSG-PAINT-006 — Uneven Coverage Troubleshooting Guide (Synthetic)

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL GUIDE**

Use after SOP-PAINT-013.

## Symptom → likely cause → check

| Pattern | Likely cause (hypothesis) | Check |
|---|---|---|
| Stripes along the stroke | Partly blocked nozzle tip | Fan pattern on test paper (SOP-PAINT-024) |
| Thin corners and edges | Gun distance or path offset | Robot path check (SOP-PAINT-015) |
| Thin everywhere at high line speed | Pass overlap below 50 % | Line speed log |
| Patchy, no robot pattern | Surface preparation | SOP-PAINT-005 |
| Primer showing through basecoat | Thin primer upstream | Primer film 25–35 µm (SOP-PAINT-018) |

## Past case

INC-PAINT-006: a worn primer nozzle on BOOTH-04 left thin stripes that showed through the
basecoat.

## Escalation

Draft a maintenance inspection ticket for the nozzle or robot path, for human approval.
