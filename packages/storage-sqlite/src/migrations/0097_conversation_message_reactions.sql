CREATE TABLE conversation_message_reactions (
 entry_id TEXT PRIMARY KEY REFERENCES conversation_timeline(entry_id),
 conversation_id TEXT NOT NULL REFERENCES conversation_catalog(conversation_id),
 actor_id TEXT NOT NULL,
 effective_user_id TEXT NOT NULL,
 assistant_id TEXT NOT NULL,
 relationship_id TEXT NOT NULL,
 emoji TEXT,
 correction TEXT,
 revision INTEGER NOT NULL CHECK(revision >= 1),
 emoji_token TEXT,
 correction_token TEXT,
 updated_at TEXT NOT NULL
);
CREATE INDEX conversation_reaction_scope ON conversation_message_reactions(effective_user_id,assistant_id,relationship_id,conversation_id);
CREATE TRIGGER conversation_reaction_redaction AFTER UPDATE OF content_state ON conversation_timeline
 WHEN NEW.content_state <> 'retained' BEGIN
 DELETE FROM conversation_message_reactions WHERE entry_id=NEW.entry_id;
 END;
