-- Selected conversation-delivery/1 plan. No transcript, audio, cookie,
-- provider arguments, raw effects or duplicate display values live here.
CREATE TABLE conversation_submissions (
  ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL,
  effective_user_id TEXT NOT NULL,
  assistant_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversation_catalog(conversation_id),
  request_id TEXT NOT NULL,
  turn_id TEXT NOT NULL UNIQUE,
  authority_digest TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  modality TEXT NOT NULL CHECK(modality IN ('text','voice')),
  state TEXT NOT NULL CHECK(state IN ('submitted','accepted','generating','interrupted','failed','completed')),
  disposition TEXT NOT NULL CHECK(disposition IN ('pending','settled','unknown','notAdmitted')),
  effect TEXT NOT NULL DEFAULT 'none' CHECK(effect IN ('none','pending','committed','unknown')),
  audio_delivery TEXT NOT NULL DEFAULT 'unobserved' CHECK(audio_delivery IN ('unobserved','started','interrupted','completed')),
  revision INTEGER NOT NULL CHECK(revision>=1),
  attempt INTEGER NOT NULL DEFAULT 1 CHECK(attempt>=1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(actor_id,effective_user_id,assistant_id,conversation_id,request_id)
);
CREATE INDEX conversation_unresolved ON conversation_submissions(conversation_id,actor_id,effective_user_id,ordinal)
  WHERE disposition!='settled';
CREATE TABLE conversation_delivery_effects (
  turn_id TEXT NOT NULL REFERENCES conversation_submissions(turn_id),
  owner TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('list','activity')),
  operation_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','committed','unknown')),
  PRIMARY KEY(turn_id,kind,operation_id),
  UNIQUE(owner,kind,operation_id)
);
CREATE TABLE conversation_delivery_events (
  conversation_id TEXT NOT NULL REFERENCES conversation_catalog(conversation_id),
  event_sequence INTEGER NOT NULL,
  entry_id TEXT,
  occurred_at TEXT NOT NULL,
  PRIMARY KEY(conversation_id,event_sequence)
);
-- The catalog already advances this sequence in the same transaction as
-- each timeline observation, edit, dismissal and erasure. Store pointers,
-- then reproject the current entry through all original retention fences.
CREATE TRIGGER conversation_delivery_insert AFTER INSERT ON conversation_timeline
BEGIN
  INSERT INTO conversation_delivery_events
    SELECT NEW.conversation_id,event_sequence+1,NEW.entry_id,NEW.updated_at FROM conversation_catalog
    WHERE conversation_id=NEW.conversation_id
    ON CONFLICT(conversation_id,event_sequence) DO UPDATE SET entry_id=NULL;
  UPDATE conversation_submissions
    SET state=NEW.state,updated_at=MAX(updated_at,NEW.updated_at),revision=revision+1,
        disposition=CASE WHEN effect='unknown' THEN 'unknown'
          WHEN NEW.state IN ('interrupted','failed','completed') THEN
            CASE WHEN effect='pending' THEN 'unknown' ELSE 'settled' END
          ELSE 'pending' END
    WHERE NEW.speaker='assistant' AND conversation_id=NEW.conversation_id
      AND turn_id=NEW.turn_id AND actor_id=NEW.actor_id AND effective_user_id=NEW.effective_user_id
      AND modality=NEW.modality AND state!=NEW.state AND disposition='pending';
END;
CREATE TRIGGER conversation_delivery_change AFTER UPDATE OF revision ON conversation_timeline
BEGIN
  INSERT INTO conversation_delivery_events
    SELECT NEW.conversation_id,event_sequence+1,NEW.entry_id,NEW.updated_at FROM conversation_catalog
    WHERE conversation_id=NEW.conversation_id
    ON CONFLICT(conversation_id,event_sequence) DO UPDATE SET entry_id=NULL;
  UPDATE conversation_submissions
    SET state=NEW.state,updated_at=MAX(updated_at,NEW.updated_at),revision=revision+1,
        disposition=CASE WHEN effect='unknown' THEN 'unknown'
          WHEN NEW.state IN ('interrupted','failed','completed') THEN
            CASE WHEN effect='pending' THEN 'unknown' ELSE 'settled' END
          ELSE 'pending' END
    WHERE NEW.speaker='assistant' AND conversation_id=NEW.conversation_id
      AND turn_id=NEW.turn_id AND actor_id=NEW.actor_id AND effective_user_id=NEW.effective_user_id
      AND modality=NEW.modality AND state!=NEW.state AND disposition='pending';
END;
CREATE TRIGGER conversation_delivery_sequence AFTER UPDATE OF event_sequence ON conversation_catalog
WHEN NEW.event_sequence>OLD.event_sequence
BEGIN
  INSERT INTO conversation_delivery_events
    VALUES(NEW.conversation_id,NEW.event_sequence,NULL,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(conversation_id,event_sequence) DO NOTHING;
  DELETE FROM conversation_delivery_events WHERE conversation_id=NEW.conversation_id
    AND event_sequence<=NEW.event_sequence-1024;
END;
