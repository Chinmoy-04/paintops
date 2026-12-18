---
doc_id: INC-PAINT-004
doc_type: incident
defects: color_mismatch
booth_types: all
booths: BOOTH-02
batches: BC-SILVER-455-L01-A
materials: BC-SILVER-455
---

# INC-PAINT-004 — False Colour Mismatch from a Reference Panel on BOOTH-02 (Synthetic Incident Report)

> **SYNTHETIC INCIDENT REPORT — FICTIONAL EVENTS FOR A PORTFOLIO DEMO**

**Date:** 2026-09-18 · **Line:** PAINT-LINE-01 · **Booth:** BOOTH-02 (basecoat)

## Summary

From the start of the night shift every silver body from BOOTH-02 was flagged as a colour
mismatch. The paint batch (`BC-SILVER-455-L01-A`) had not changed. A new working reference
panel had been issued at shift start without being measured against the master.

## Findings (hypotheses confirmed by the review)

- The new working panel was from a different shade lot.
- Bodies measured against the master panel were within tolerance.

## Actions

- Panel withdrawn; previous working panel restored; flagged bodies re-inspected and
  released.
- SOP-PAINT-023 now requires a master comparison before a panel is used.

## Lessons

When a colour mismatch starts at a shift boundary with no batch change, check the
reference before the paint. Related: TSG-PAINT-005, SOP-PAINT-008.
