CREATE TABLE email_signal_account (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  assistant_id TEXT NOT NULL,
  relationship_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'imap' CHECK (provider IN ('imap', 'gmail', 'outlook')),
  credential_ref TEXT NOT NULL,
  identity_ref TEXT NOT NULL DEFAULT '',
  revision TEXT NOT NULL,
  preview_cursor TEXT,
  preview_ref TEXT,
  preview_scanned INTEGER NOT NULL DEFAULT 0 CHECK (preview_scanned >= 0),
  preview_unresolved INTEGER NOT NULL DEFAULT 0 CHECK (preview_unresolved >= 0),
  preview_legitimate INTEGER CHECK (preview_legitimate >= 1),
  preview_missed INTEGER CHECK (preview_missed >= 0),
  live_cursor TEXT,
  preview_expires_at INTEGER,
  preview_until INTEGER,
  preview_complete INTEGER NOT NULL DEFAULT 0 CHECK (preview_complete IN (0, 1)),
  briefing INTEGER NOT NULL DEFAULT 0 CHECK (briefing IN (0, 1)),
  urgent INTEGER NOT NULL DEFAULT 0 CHECK (urgent IN (0, 1)),
  quality_reviewed INTEGER NOT NULL DEFAULT 0 CHECK (quality_reviewed IN (0, 1)),
  quality_ref TEXT,
  catching_up INTEGER NOT NULL DEFAULT 1 CHECK (catching_up IN (0, 1)),
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
  error TEXT CHECK (error IN ('reconnect', 'stale_generation', 'retryable', 'unavailable')),
  last_attempt_at INTEGER,
  last_sync_at INTEGER
) STRICT;

CREATE INDEX email_signal_owner_account ON email_signal_account(owner_id, id);

CREATE TABLE email_signal_item (
  account_id TEXT NOT NULL REFERENCES email_signal_account(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL,
  id TEXT NOT NULL UNIQUE,
  stage TEXT NOT NULL CHECK (stage IN ('preview', 'live')),
  preview_ref TEXT,
  expires_at INTEGER NOT NULL,
  feedback TEXT CHECK (feedback IN ('important', 'not_important')),
  alert_expires_at INTEGER,
  alert_pending INTEGER NOT NULL DEFAULT 0 CHECK (alert_pending IN (0, 1)),
  PRIMARY KEY (account_id, source_key, stage)
) STRICT;
