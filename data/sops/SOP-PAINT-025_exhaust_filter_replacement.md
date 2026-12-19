---
doc_id: SOP-PAINT-025
doc_type: procedure
defects: dust_inclusion
booth_types: all
equipment: exhaust_filter
---

# SOP-PAINT-025 — Exhaust Filter Replacement (Synthetic)

**Document ID:** SOP-PAINT-025  
**Title:** Exhaust Filter Set Replacement  

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL SOP**  
> Fictional demo content only.

## Purpose

Describe the synthetic replacement of a booth's exhaust filter set.

## When to replace

- The demo interval for `exhaust_filter` is **21 days**, or
- the filter differential pressure exceeds **250 Pa**, whichever comes first.

A clean filter set reads about 120 Pa in the synthetic telemetry.

## Steps

1. Stop painting and let the booth run its purge cycle.
2. Bag the loaded filters inside the booth; do not shake them out.
3. Fit the new set, check the frame seals, and run the booth empty for 10 minutes.
4. Confirm the differential pressure is back near 120 Pa and the downdraft is at least
   1.8 m/s.
5. Log `exhaust_filter` / `replaced`.

## Related synthetic procedures

- SOP-PAINT-009 (filter maintenance)
- TSG-PAINT-008 (rising filter differential pressure)
- INC-PAINT-003 (overdue filter incident)
