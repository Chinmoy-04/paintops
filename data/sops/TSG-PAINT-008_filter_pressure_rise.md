---
doc_id: TSG-PAINT-008
doc_type: troubleshooting
defects: dust_inclusion
booth_types: all
equipment: exhaust_filter
---

# TSG-PAINT-008 — Rising Filter Differential Pressure (Synthetic)

> **SYNTHETIC TRAINING EXAMPLE — NOT AN APPROVED INDUSTRIAL GUIDE**

The filter differential pressure (`filter_dp_pa`) is the pressure drop across the exhaust
filter set. It rises as the filter loads with overspray.

## Normal and abnormal (demo values)

- Clean set: about 120 Pa; a slow rise of about 10 Pa over two days is normal.
- Above 200 Pa: loaded; airflow starts to fall.
- Above 250 Pa: replace now (SOP-PAINT-025).

## What a steep rise means

A rise of more than 100 Pa in a day means the filter is loading much faster than usual:
an overdue set, a torn pre-filter letting overspray through, or a high-solids primer run.
Dust inclusions usually follow within hours because the downdraft weakens.

## Checks

1. Last `exhaust_filter` replacement against the 21-day interval.
2. Airflow trend at the same time.
3. Whether other booths of the line show the same rise.

## Past case

INC-PAINT-003: BOOTH-07's filter set was 30 days old; the pressure passed 250 Pa and dust
inclusions followed.
