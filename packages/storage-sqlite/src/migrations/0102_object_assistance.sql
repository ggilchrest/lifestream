-- Selected only with object-assistance/1. The receipt never contains a
-- frame, provider output, physical label, location or memory text.
CREATE TABLE object_action_receipts (
 action_ref TEXT PRIMARY KEY,
 scope_key TEXT NOT NULL CHECK(length(scope_key)=64),
 context_key TEXT NOT NULL CHECK(length(context_key)=64),
 site_ref TEXT NOT NULL CHECK(length(site_ref) BETWEEN 1 AND 128),
 capability TEXT NOT NULL CHECK(capability IN ('camera.captureFrame','vision.identifySubject','world.enrollItem','world.searchForObject')),
 request_digest TEXT NOT NULL CHECK(length(request_digest)=64),
 review_ref TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('review','declined','submitted','running','completed','cancelled','timedOut','unavailable','outcomeUnknown','expired')),
 approval_ref TEXT UNIQUE,
 memory_key TEXT,
 policy_revision INTEGER,
 meaning_digest TEXT,
 memory_id TEXT UNIQUE,
 association TEXT NOT NULL DEFAULT 'none' CHECK(association IN ('none','requested','pending','saved','withheld','forgotten')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((state IN ('review','declined','expired'))=(approval_ref IS NULL)),
 CHECK(meaning_digest IS NULL OR length(meaning_digest)=64),
 CHECK(association='none' OR capability='world.enrollItem')
);
CREATE INDEX object_scope ON object_action_receipts(scope_key,updated_at DESC,action_ref);

-- The one-way matching value is permitted only until resolution of the
-- explicitly reviewed association. A policy change retires it immediately.
CREATE TRIGGER object_policy_changed AFTER UPDATE ON automatic_memory_policies
WHEN NEW.enabled<>1 OR OLD.revision<>NEW.revision
BEGIN
 UPDATE object_action_receipts SET association='withheld',meaning_digest=NULL,
  memory_key=NULL,policy_revision=NULL,memory_id=NULL,revision=revision+1
 WHERE memory_key=OLD.scope_key AND association IN ('requested','pending');
END;
CREATE TRIGGER object_policy_removed AFTER DELETE ON automatic_memory_policies
BEGIN
 UPDATE object_action_receipts SET association='withheld',meaning_digest=NULL,
  memory_key=NULL,policy_revision=NULL,memory_id=NULL,revision=revision+1
 WHERE memory_key=OLD.scope_key AND association IN ('requested','pending');
END;
CREATE TRIGGER object_memory_forgotten AFTER UPDATE OF lifecycle_json ON memories
WHEN json_valid(NEW.lifecycle_json) AND json_extract(NEW.lifecycle_json,'$.status') IN ('invalidated','superseded')
BEGIN
 UPDATE object_action_receipts SET association='forgotten',meaning_digest=NULL,
  memory_key=NULL,policy_revision=NULL,memory_id=NULL,revision=revision+1 WHERE memory_id=OLD.id;
END;
CREATE TRIGGER object_memory_removed AFTER DELETE ON memories
BEGIN
 UPDATE object_action_receipts SET association='forgotten',meaning_digest=NULL,
  memory_key=NULL,policy_revision=NULL,memory_id=NULL,revision=revision+1 WHERE memory_id=OLD.id;
END;
