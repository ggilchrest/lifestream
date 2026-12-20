-- Unselected draft 0098. Apply only in an explicitly selected combined plan after 0097.
-- Owner-local derived metadata; no source bodies, credentials, prompts, message content,
-- delivery outcomes, job reservations or standalone authority records.
CREATE TABLE discovery_state_scopes (
  scope_key TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  relationship_id TEXT NOT NULL,
  deployment_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('public','private')),
  source_ref TEXT, account_ref TEXT, folder_ref TEXT,
  policy_revision TEXT NOT NULL,
  recovery_epoch TEXT NOT NULL,
  owner_revision INTEGER NOT NULL CHECK(owner_revision>=0),
  clock_ms INTEGER NOT NULL,
  CHECK((kind='public' AND source_ref IS NOT NULL AND account_ref IS NULL AND folder_ref IS NULL) OR
        (kind='private' AND source_ref IS NULL AND account_ref IS NOT NULL AND folder_ref IS NOT NULL))
);
CREATE INDEX discovery_state_owner ON discovery_state_scopes(assistant_id,user_id,relationship_id,deployment_id);
CREATE TABLE discovery_state_findings (
  scope_key TEXT NOT NULL REFERENCES discovery_state_scopes(scope_key) ON DELETE CASCADE,
  canonical_key TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>=1),
  material_revision TEXT NOT NULL,
  expires_ms INTEGER NOT NULL,
  next_evaluation_ms INTEGER NOT NULL,
  payload_json TEXT NOT NULL CHECK(length(CAST(payload_json AS BLOB))<=16384),
  PRIMARY KEY(scope_key,canonical_key)
);
CREATE INDEX discovery_state_due ON discovery_state_findings(scope_key,next_evaluation_ms,expires_ms);
CREATE INDEX discovery_state_expiry ON discovery_state_findings(scope_key,expires_ms);
-- Only opaque canonical digests; bounded by repository. Never a shadow source store.
CREATE TABLE discovery_state_erasures (
  scope_key TEXT NOT NULL REFERENCES discovery_state_scopes(scope_key) ON DELETE CASCADE,
  canonical_key TEXT NOT NULL,
  PRIMARY KEY(scope_key,canonical_key)
);
CREATE TABLE discovery_state_cadence (
  scope_key TEXT PRIMARY KEY REFERENCES discovery_state_scopes(scope_key) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK(revision>=0),
  valid_until_ms INTEGER NOT NULL,
  attempt_id TEXT,
  reservation_ref TEXT,
  payload_json TEXT CHECK(payload_json IS NULL OR length(CAST(payload_json AS BLOB))<=4096),
  CHECK((attempt_id IS NULL)=(reservation_ref IS NULL))
);
CREATE UNIQUE INDEX discovery_state_current_attempt ON discovery_state_cadence(attempt_id) WHERE attempt_id IS NOT NULL;
CREATE TABLE discovery_state_cursors (
  scope_key TEXT PRIMARY KEY REFERENCES discovery_state_scopes(scope_key) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK(revision>=1),
  valid_until_ms INTEGER NOT NULL,
  cursor TEXT CHECK(cursor IS NULL OR length(CAST(cursor AS BLOB))<=512),
  last_page_ref TEXT,
  caught_up INTEGER NOT NULL CHECK(caught_up IN (0,1)),
  CHECK((cursor IS NULL)=(last_page_ref IS NULL))
);
