---
doc_id: TSG-PAINT-001
doc_type: troubleshooting
defects: orange_peel
booth_types: all
equipment: spray_nozzle, booth_hvac
---

# TSG-PAINT-001 — Orange Peel Troubleshooting Guide (Synthetic)

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL GUIDE**

Use this guide after SOP-PAINT-002 has confirmed the defect. Work down the table; stop at
the first row whose check is positive and record it as a hypothesis.

## Symptom → likely cause → check

| Pattern | Likely cause (hypothesis) | Check |
|---|---|---|
| Texture builds up over a few hours, humidity rising | Slow, uneven solvent release in a humid booth | Humidity above 65 % in the telemetry (TSG-PAINT-007) |
| Texture with low downdraft | Poor levelling, overspray settling | Airflow below 1.8 m/s |
| Texture on one robot side only | Fouled or worn nozzle on that robot | Nozzle overdue against the 7-day interval (SOP-PAINT-024) |
| Texture starting with a new batch | Material too thick | Batch viscosity above 26 s (SOP-PAINT-020) |
| Texture plus dry spray at panel edges | Gun distance too long | Robot path check (SOP-PAINT-015) |

## Combined causes

In the synthetic data the strongest orange peel case combines a humid, low-airflow booth
with an overdue nozzle (see INC-PAINT-001). Report every positive check, not only the
first.

## Do not

- Do not change booth setpoints or robot programs from an investigation.
- Do not call a hypothesis a confirmed root cause.
