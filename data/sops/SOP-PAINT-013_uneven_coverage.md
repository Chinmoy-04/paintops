---
doc_id: SOP-PAINT-013
doc_type: procedure
defects: uneven_coverage
booth_types: all
equipment: spray_nozzle
---

# SOP-PAINT-013 — Uneven Coverage Investigation (Synthetic)

**Document ID:** SOP-PAINT-013  
**Title:** Uneven Coverage and Thin Film Investigation  

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL SOP**  
> Fictional demo content only.

## Purpose

Guide synthetic investigation of patchy film build, thin spots and stripes where the
substrate or primer shows through.

## Applicable station

All synthetic booths.

## Example defect symptoms

- Stripes along the robot stroke direction
- Thin edges on panel corners
- Light patches on one side of the body only

## Inspection checks

1. Confirm `defect_type=uneven_coverage`.
2. Check whether the stripes follow the stroke direction: that points at the spray fan.
3. Inspect the spray nozzle for a partly blocked tip (SOP-PAINT-004, SOP-PAINT-024).
4. Compare film build readings on left and right sides (SOP-PAINT-015).
5. Check line speed: at the upper speeds the overlap between passes falls below 50 %.

## Possible contributing factors (hypotheses only)

- Partly blocked or worn nozzle
- Robot path offset after maintenance
- Line speed too high for the programmed overlap
- Poor surface preparation (SOP-PAINT-005)

## Suggested escalation / review steps

Draft a maintenance ticket for nozzle inspection when coverage defects recur in one
booth. Human approval is required.

## Related synthetic procedures

- SOP-PAINT-015 (robot path and film build)
- SOP-PAINT-024 (nozzle replacement)
- TSG-PAINT-006 (uneven coverage troubleshooting)
