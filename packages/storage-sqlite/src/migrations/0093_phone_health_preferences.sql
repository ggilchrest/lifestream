CREATE TABLE phone_health_preferences (
  principal_id TEXT NOT NULL, endpoint_id TEXT NOT NULL, assistant_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
  request_id TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  policy_floor INTEGER NOT NULL DEFAULT 0, session_id TEXT NOT NULL, deployment TEXT NOT NULL,
  enrollment_id TEXT, source_namespace TEXT, categories TEXT NOT NULL,
  feed TEXT NOT NULL CHECK(feed IN ('off','preparing','ready','blocked')),
  progress INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(principal_id,endpoint_id,assistant_id)
);
CREATE TABLE phone_health_commands (
  principal_id TEXT NOT NULL, endpoint_id TEXT NOT NULL, assistant_id TEXT NOT NULL,
  request_id TEXT NOT NULL, revision INTEGER NOT NULL,
  PRIMARY KEY(principal_id,endpoint_id,assistant_id,request_id),
  UNIQUE(principal_id,endpoint_id,assistant_id,revision)
);

-- Policy SQL and this publication intent commit together before the journal rename.
CREATE TABLE phone_health_policy_publication (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), principal_id TEXT NOT NULL,
  before_hash TEXT NOT NULL, after_hash TEXT NOT NULL, added_fences TEXT NOT NULL,
  next_epoch INTEGER NOT NULL
);

-- Appending a sample cannot withdraw a fact in an in-flight, time-stamped answer.
-- Destructive record edits and changes to authority invalidate captured answers.
CREATE TABLE phone_health_answer_epoch (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), epoch INTEGER NOT NULL CHECK(epoch>=0)
);
INSERT INTO phone_health_answer_epoch VALUES(1,0);
CREATE TRIGGER phone_health_answer_mobile_context_records_update AFTER UPDATE ON mobile_context_records
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_records_delete AFTER DELETE ON mobile_context_records
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_policy_records_update AFTER UPDATE ON mobile_context_policy_records
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_policy_records_delete AFTER DELETE ON mobile_context_policy_records
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_enrollments_insert AFTER INSERT ON mobile_context_enrollments
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_enrollments_update AFTER UPDATE ON mobile_context_enrollments
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_enrollments_delete AFTER DELETE ON mobile_context_enrollments
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_sources_insert AFTER INSERT ON mobile_context_sources
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_sources_update AFTER UPDATE ON mobile_context_sources
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_sources_delete AFTER DELETE ON mobile_context_sources
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_policy_decisions_insert AFTER INSERT ON mobile_context_policy_decisions
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_policy_decisions_update AFTER UPDATE ON mobile_context_policy_decisions
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_policy_decisions_delete AFTER DELETE ON mobile_context_policy_decisions
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_policy_operations_update AFTER UPDATE ON mobile_context_policy_operations
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_mobile_context_policy_operations_delete AFTER DELETE ON mobile_context_policy_operations
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_phone_health_preferences_insert AFTER INSERT ON phone_health_preferences
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_phone_health_preferences_update AFTER UPDATE OF enabled,revision,policy_floor,deployment,categories,source_namespace,enrollment_id ON phone_health_preferences
WHEN NEW.enabled IS NOT OLD.enabled OR NEW.revision IS NOT OLD.revision OR NEW.policy_floor IS NOT OLD.policy_floor OR NEW.deployment IS NOT OLD.deployment OR NEW.categories IS NOT OLD.categories OR NEW.source_namespace IS NOT OLD.source_namespace OR NEW.enrollment_id IS NOT OLD.enrollment_id
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
CREATE TRIGGER phone_health_answer_phone_health_preferences_delete AFTER DELETE ON phone_health_preferences
BEGIN UPDATE phone_health_answer_epoch SET epoch=epoch+1 WHERE singleton=1; END;
