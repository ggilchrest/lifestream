-- Explicit visual appearance plan. No raw frames, provider text or user
-- identifiers. Derived rows live only for an exact retained source digest.
CREATE TABLE visual_appearance_assessments(
  episode_id TEXT PRIMARY KEY REFERENCES visual_observation_episodes(episode_id) ON DELETE CASCADE,
  source_digest TEXT NOT NULL CHECK(length(source_digest)=64),
  observation_id TEXT NOT NULL CHECK(length(observation_id) BETWEEN 1 AND 256),
  observation_revision INTEGER NOT NULL CHECK(observation_revision>0),
  head_visibility TEXT NOT NULL CHECK(head_visibility IN ('usable','occluded','outOfFrame','unknown')),
  hat TEXT NOT NULL CHECK(hat IN ('present','notVisible','unknown')),
  basis_digest TEXT NOT NULL CHECK(length(basis_digest)=64),
  CHECK(head_visibility='usable' OR hat='unknown')
);
-- Coverage is invalidated even by late admissions, contrary evidence, a
-- projection that advances the episode, or removal of an assessment.
CREATE TABLE visual_appearance_revisions(
  scope_key TEXT PRIMARY KEY REFERENCES visual_memory_policies(scope_key) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK(revision>0)
);
INSERT INTO visual_appearance_revisions SELECT scope_key,1 FROM visual_memory_policies;
CREATE TRIGGER visual_appearance_episode_created AFTER INSERT ON visual_observation_episodes
BEGIN
  INSERT INTO visual_appearance_revisions VALUES(NEW.scope_key,1)
  ON CONFLICT(scope_key) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER visual_appearance_episode_changed AFTER UPDATE ON visual_observation_episodes
BEGIN
  DELETE FROM visual_appearance_assessments WHERE episode_id=OLD.episode_id AND
    (NEW.state<>'retained' OR NEW.scope_key<>OLD.scope_key OR NEW.payload_json IS NULL OR
      CASE WHEN json_valid(NEW.payload_json) THEN
       json_extract(NEW.payload_json,'$.state') IS NOT 'retained'
       OR json_extract(NEW.payload_json,'$.sourceDigest') IS NOT source_digest
       OR json_array_length(NEW.payload_json,'$.correctionRefs')<>0
      ELSE 1 END);
  INSERT INTO visual_appearance_revisions VALUES(OLD.scope_key,1)
  ON CONFLICT(scope_key) DO UPDATE SET revision=revision+1;
  INSERT INTO visual_appearance_revisions SELECT NEW.scope_key,1 WHERE NEW.scope_key<>OLD.scope_key
  ON CONFLICT(scope_key) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER visual_appearance_episode_removed AFTER DELETE ON visual_observation_episodes
BEGIN
  INSERT INTO visual_appearance_revisions VALUES(OLD.scope_key,1)
  ON CONFLICT(scope_key) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER visual_appearance_assessment_created AFTER INSERT ON visual_appearance_assessments
BEGIN
  UPDATE visual_appearance_revisions SET revision=revision+1
  WHERE scope_key=(SELECT scope_key FROM visual_observation_episodes WHERE episode_id=NEW.episode_id);
END;
CREATE TRIGGER visual_appearance_assessment_immutable BEFORE UPDATE ON visual_appearance_assessments
BEGIN
  SELECT RAISE(ABORT,'visual_assessment_requires_new_source');
END;
CREATE TRIGGER visual_appearance_assessment_removed AFTER DELETE ON visual_appearance_assessments
BEGIN
  UPDATE visual_appearance_revisions SET revision=revision+1
  WHERE scope_key=(SELECT scope_key FROM visual_observation_episodes WHERE episode_id=OLD.episode_id);
END;
