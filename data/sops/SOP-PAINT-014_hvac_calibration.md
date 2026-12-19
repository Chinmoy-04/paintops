---
doc_id: SOP-PAINT-014
doc_type: procedure
defects: orange_peel, runs_sags
booth_types: all
equipment: booth_hvac
---

# SOP-PAINT-014 — Booth HVAC Sensor Calibration (Synthetic)

**Document ID:** SOP-PAINT-014  
**Title:** Booth Temperature and Humidity Sensor Calibration  

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL SOP**  
> Fictional demo content only.

## Purpose

Describe a synthetic calibration check of booth temperature and humidity sensors, so that
environment evidence in an investigation can be trusted.

## Applicable station

The booth air-handling units (`booth_hvac`) of all nine synthetic booths.

## Calibration interval

The demo interval for `booth_hvac` calibration is 60 days. An investigation that relies on
humidity or temperature readings should note the last calibration date.

## Calibration steps

1. Place the reference hygrometer beside the booth sensor for 15 minutes.
2. Record both readings. A humidity difference above 3 percentage points or a temperature
   difference above 0.5 °C means the sensor is out of tolerance.
3. Adjust the offset in the booth controller, then repeat step 2.
4. Log the calibration as `booth_hvac` / `calibrated` in the maintenance log.

## Possible contributing factors (hypotheses only)

- Sensor drift making a humid booth read normal (or the reverse)
- A recently replaced sensor without an offset

## Suggested escalation / review steps

If an orange peel or runs investigation depends on humidity readings and the sensor is past
its interval, add "verify sensor calibration" to the ticket draft.

## Related synthetic procedures

- SOP-PAINT-003 (booth environment)
- TSG-PAINT-007 (humidity excursions in clearcoat booths)
