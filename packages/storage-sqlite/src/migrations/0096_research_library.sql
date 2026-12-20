CREATE TABLE research_relationship_fences (
 relationship_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL, recovery_epoch TEXT
);
CREATE TABLE research_scopes (
 scope_key TEXT PRIMARY KEY, relationship_id TEXT NOT NULL, epoch INTEGER NOT NULL DEFAULT 0,
 clock_ms INTEGER NOT NULL, recovery_epoch TEXT NOT NULL
);
CREATE TABLE research_topics (
 scope_key TEXT NOT NULL REFERENCES research_scopes(scope_key) ON DELETE CASCADE,
 topic_id TEXT NOT NULL, revision INTEGER NOT NULL, policy_revision TEXT NOT NULL,
 title TEXT NOT NULL, edition TEXT NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(scope_key,topic_id)
);
CREATE TABLE research_sources (
 scope_key TEXT NOT NULL, topic_id TEXT NOT NULL, revision_id TEXT NOT NULL,
 source_id TEXT NOT NULL, rights_until INTEGER, representation_key TEXT NOT NULL, bytes_key TEXT NOT NULL, family_digest_key TEXT NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(scope_key,topic_id,revision_id),
 FOREIGN KEY(scope_key,topic_id) REFERENCES research_topics(scope_key,topic_id) ON DELETE CASCADE
);
CREATE TABLE research_claims (
 scope_key TEXT NOT NULL, topic_id TEXT NOT NULL, revision_id TEXT NOT NULL,
 claim_id TEXT NOT NULL, qualified_key TEXT NOT NULL, identity_key TEXT NOT NULL, statement_key TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
 usable_until INTEGER, purge_after INTEGER, payload TEXT NOT NULL,
 PRIMARY KEY(scope_key,topic_id,revision_id),
 FOREIGN KEY(scope_key,topic_id) REFERENCES research_topics(scope_key,topic_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX research_current_claim ON research_claims(scope_key,topic_id,claim_id) WHERE active=1;
CREATE UNIQUE INDEX research_current_identity ON research_claims(scope_key,identity_key) WHERE active=1;
CREATE INDEX research_claim_lookup ON research_claims(scope_key,topic_id,qualified_key,active,usable_until);
CREATE INDEX research_claim_expiry ON research_claims(purge_after);
CREATE TABLE research_edges (
 scope_key TEXT NOT NULL, topic_id TEXT NOT NULL, claim_revision TEXT NOT NULL, source_revision TEXT NOT NULL,
 payload TEXT NOT NULL,
 PRIMARY KEY(scope_key,topic_id,claim_revision,source_revision),
 FOREIGN KEY(scope_key,topic_id,claim_revision) REFERENCES research_claims(scope_key,topic_id,revision_id) ON DELETE CASCADE,
 FOREIGN KEY(scope_key,topic_id,source_revision) REFERENCES research_sources(scope_key,topic_id,revision_id) ON DELETE CASCADE
);
CREATE INDEX research_edge_reverse ON research_edges(scope_key,topic_id,source_revision);
CREATE TABLE research_checks (
 scope_key TEXT NOT NULL, topic_id TEXT NOT NULL, check_id TEXT NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(scope_key,topic_id,check_id),
 FOREIGN KEY(scope_key,topic_id) REFERENCES research_topics(scope_key,topic_id) ON DELETE CASCADE
);
CREATE TABLE research_denials (
 scope_key TEXT NOT NULL REFERENCES research_scopes(scope_key) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('topic','source','claim')),
 target_id TEXT NOT NULL,
 PRIMARY KEY(scope_key,kind,target_id)
);

CREATE TABLE research_identity_denials (
 scope_key TEXT NOT NULL REFERENCES research_scopes(scope_key) ON DELETE CASCADE,
 identity_digest TEXT NOT NULL, PRIMARY KEY(scope_key,identity_digest)
);
-- Derived current-only search data. Content contains topic labels or normalized checked claims, never source bodies.
CREATE TABLE research_projection (
 projection_id INTEGER PRIMARY KEY,
 scope_key TEXT NOT NULL, topic_id TEXT NOT NULL, claim_revision TEXT,
 content TEXT NOT NULL, usable_until INTEGER, effective_from INTEGER, fixed INTEGER NOT NULL CHECK(fixed IN (0,1)),
 FOREIGN KEY(scope_key,topic_id) REFERENCES research_topics(scope_key,topic_id) ON DELETE CASCADE,
 FOREIGN KEY(scope_key,topic_id,claim_revision) REFERENCES research_claims(scope_key,topic_id,revision_id) ON DELETE CASCADE,
 UNIQUE(scope_key,topic_id,claim_revision)
);
CREATE UNIQUE INDEX research_projection_topic ON research_projection(scope_key,topic_id) WHERE claim_revision IS NULL;
CREATE INDEX research_projection_expiry ON research_projection(usable_until) WHERE usable_until IS NOT NULL;
CREATE VIRTUAL TABLE research_projection_fts USING fts5(scope_key,content,content='research_projection',content_rowid='projection_id');
CREATE TRIGGER research_projection_insert AFTER INSERT ON research_projection BEGIN
 INSERT INTO research_projection_fts(rowid,scope_key,content) VALUES(new.projection_id,new.scope_key,new.content);
END;
CREATE TRIGGER research_projection_delete AFTER DELETE ON research_projection BEGIN
 INSERT INTO research_projection_fts(research_projection_fts,rowid,scope_key,content) VALUES('delete',old.projection_id,old.scope_key,old.content);
END;
CREATE TRIGGER research_topic_projection_insert AFTER INSERT ON research_topics BEGIN
 INSERT INTO research_projection(scope_key,topic_id,content,fixed) VALUES(new.scope_key,new.topic_id,new.title||' '||coalesce((SELECT group_concat(value,' ') FROM json_each(new.payload,'$.aliases')),''),0);
END;
CREATE TRIGGER research_topic_projection_update AFTER UPDATE OF title,payload ON research_topics BEGIN
 DELETE FROM research_projection WHERE scope_key=new.scope_key AND topic_id=new.topic_id AND claim_revision IS NULL;
 INSERT INTO research_projection(scope_key,topic_id,content,fixed) VALUES(new.scope_key,new.topic_id,new.title||' '||coalesce((SELECT group_concat(value,' ') FROM json_each(new.payload,'$.aliases')),''),0);
END;
CREATE TRIGGER research_claim_projection_retire AFTER UPDATE OF active ON research_claims WHEN new.active=0 BEGIN
 DELETE FROM research_projection WHERE scope_key=new.scope_key AND topic_id=new.topic_id AND claim_revision=new.revision_id;
END;
CREATE TRIGGER research_edge_projection_remove AFTER DELETE ON research_edges BEGIN
 DELETE FROM research_projection WHERE scope_key=old.scope_key AND topic_id=old.topic_id AND claim_revision=old.claim_revision;
END;