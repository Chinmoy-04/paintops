---
doc_id: SOP-PAINT-024
doc_type: procedure
defects: orange_peel, uneven_coverage
booth_types: all
equipment: spray_nozzle
---

# SOP-PAINT-024 — Spray Nozzle Cleaning and Replacement (Synthetic)

**Document ID:** SOP-PAINT-024  
**Title:** Spray Nozzle Cleaning and Replacement  

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL SOP**  
> Fictional demo content only.

## Purpose

Describe the synthetic routine for cleaning and replacing robot spray nozzles.

## Interval

The demo cleaning interval for `spray_nozzle` is **7 days**. A nozzle not cleaned for
longer is "overdue" in the maintenance check of an investigation.

## Cleaning

1. Purge the gun with solvent with the robot in its service position.
2. Remove the tip and air cap; soak in approved cleaner; use only soft brushes. A wire
   brush scratches the orifice and ruins the fan.
3. Check the fan pattern on test paper: it must be an even ellipse with no heavy ends.
4. Log `spray_nozzle` / `cleaned` with the technician id.

## Replacement

Replace the tip when the fan stays uneven after cleaning or the orifice is visibly worn.
Log `spray_nozzle` / `replaced`.

## What a fouled nozzle causes

Poor atomisation gives texture (orange peel); a partly blocked tip gives stripes (uneven
coverage).

## Related synthetic procedures

- SOP-PAINT-004 (spray nozzle inspection)
- SOP-PAINT-013 (uneven coverage)
