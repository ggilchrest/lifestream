-- Retained list references, never snapshots of item content or model output.
CREATE TABLE conversation_list_surfaces (
  entry_id TEXT PRIMARY KEY REFERENCES conversation_timeline(entry_id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  list TEXT COLLATE NOCASE NOT NULL,
  FOREIGN KEY(owner,list) REFERENCES personal_lists(owner,name) ON DELETE CASCADE
);
CREATE TRIGGER retire_conversation_list_surface AFTER UPDATE OF content_state ON conversation_timeline
WHEN NEW.content_state != 'retained' BEGIN
  DELETE FROM conversation_list_surfaces WHERE entry_id=NEW.entry_id;
END;
