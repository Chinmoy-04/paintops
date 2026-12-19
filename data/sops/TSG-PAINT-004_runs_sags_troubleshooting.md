---
doc_id: TSG-PAINT-004
doc_type: troubleshooting
defects: runs_sags
booth_types: all
equipment: spray_nozzle
---

# TSG-PAINT-004 — Runs and Sags Troubleshooting Guide (Synthetic)

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL GUIDE**

Use after SOP-PAINT-011.

## Symptom → likely cause → check

| Pattern | Likely cause (hypothesis) | Check |
|---|---|---|
| Runs on every vertical panel, starting with a batch | Thin material | Viscosity below 22 s (SOP-PAINT-020) |
| Runs only on the first bodies after a line stop | Robot dwell, extra film | Line stop log |
| Runs on one side | Path offset or worn nozzle on that robot | Film build left vs right (SOP-PAINT-015) |
| Runs with a cold booth in the morning | Slow flash-off | Booth temperature below 21 °C |
| Sagging second coat | Flash-off too short | 3-minute flash-off respected (SOP-PAINT-017) |

## Past case

INC-PAINT-005: a clearcoat batch at the bottom of the viscosity band plus a cold start
gave runs on BOOTH-09.

## Escalation

Draft a quality inspection ticket when runs recur; robot program changes need a separate
human-approved maintenance ticket.
