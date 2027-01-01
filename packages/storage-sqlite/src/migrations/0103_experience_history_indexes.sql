-- Derived indexes only. Neither the stored history nor earlier ledgers change.
-- Do not index summary text or any attribution identifiers.
CREATE INDEX experience_retained_summary ON experience_lineage(scope_key)
  WHERE json_extract(payload_json,'$.summary') <> '';
-- A backwards scan preserves the descending rowid tie-break for equal clocks.
CREATE INDEX experience_recent_history ON experience_lineage(scope_key,at_ms);
