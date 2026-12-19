---
doc_id: INC-PAINT-005
doc_type: incident
defects: runs_sags
booth_types: all
booths: BOOTH-09
batches: CC-2K-HS-900-L03-C
materials: CC-2K-HS-900
equipment: booth_hvac
---

# INC-PAINT-005 — Clearcoat Runs After a Cold Start on BOOTH-09 (Synthetic Incident Report)

> **SYNTHETIC INCIDENT REPORT — FICTIONAL EVENTS FOR A PORTFOLIO DEMO**

**Date:** 2026-08-30 · **Line:** PAINT-LINE-03 · **Booth:** BOOTH-09 (clearcoat)

## Summary

Runs on doors and tailgates on the first two hours of a Monday shift. The booth started
at 18.5 °C after a weekend with the heating off, and clearcoat batch
`CC-2K-HS-900-L03-C` measured 22.1 s, at the bottom of the demo band.

## Findings (hypotheses confirmed by the review)

- The cold booth slowed flash-off; thin material flowed on vertical panels.
- Runs stopped once the booth reached 21 °C, about 90 minutes into the shift.

## Actions

- The booth now pre-heats for one hour before a Monday start.
- Batches at the edge of the viscosity band are flagged at loading.

## Lessons

Two borderline conditions (temperature, viscosity) together caused the defect; neither
was out of band on its own. Related: TSG-PAINT-004, SOP-PAINT-011, SOP-PAINT-017.
