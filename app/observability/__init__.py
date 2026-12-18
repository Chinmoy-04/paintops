"""Phase 8: traces (Langfuse), metrics (Prometheus) and structured logs, joined by id.

The join key is the investigation id. Its trace id is the same UUID without dashes
(`trace_id_for`), so the UI, Langfuse, the Grafana exemplars and every log line of a
run can be matched without a lookup table.
"""
