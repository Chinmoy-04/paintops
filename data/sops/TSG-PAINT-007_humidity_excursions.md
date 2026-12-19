---
doc_id: TSG-PAINT-007
doc_type: troubleshooting
defects: orange_peel, runs_sags
booth_types: clear
equipment: booth_hvac
---

# TSG-PAINT-007 — Humidity Excursions in Clearcoat Booths (Synthetic)

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL GUIDE**

Clearcoat is the coat most sensitive to booth humidity. This guide covers what to check
when the humidity reading leaves the 45–65 % demo window.

## Reading the telemetry

- A slow climb over several hours with falling airflow usually means the air-handling unit
  is not keeping up (fouled coil, door open, weather).
- A sudden jump that the other booths of the line do not show points at the sensor or a
  door left open.
- Humidity rising together with temperature: check the HVAC first.

## Effects

- Above 65 %: slower, uneven solvent release; orange peel on clearcoat.
- Above 70 % with low airflow: also runs, because the film stays wet longer.

## Checks

1. Plot humidity and airflow for the last 6–12 hours.
2. Check the `booth_hvac` calibration date (60-day demo interval, SOP-PAINT-014).
3. Check door and curtain closures.

## Past case

INC-PAINT-001: humidity on BOOTH-03 climbed above 70 % over an afternoon; orange peel
clustered, together with an overdue nozzle.
