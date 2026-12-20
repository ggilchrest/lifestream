CREATE TABLE reminder_devices (
  owner TEXT NOT NULL, endpoint TEXT NOT NULL, assistant TEXT NOT NULL,
  revision INTEGER NOT NULL, token TEXT, environment TEXT NOT NULL, topic TEXT NOT NULL,
  PRIMARY KEY (owner, endpoint), UNIQUE(environment, topic, token)
);
CREATE TABLE reminder_targets (
  item TEXT NOT NULL REFERENCES personal_list_items(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL, owner TEXT NOT NULL, endpoint TEXT NOT NULL,
  shown_at INTEGER, lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
  device_revision INTEGER, push_state TEXT NOT NULL DEFAULT 'waiting'
    CHECK(push_state IN ('waiting','accepted','cleared','unavailable')),
  next_attempt INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(item,revision,endpoint)
);
CREATE INDEX reminder_target_device ON reminder_targets(owner,endpoint);
CREATE INDEX reminder_target_retry ON reminder_targets(next_attempt) WHERE device_revision IS NOT NULL;
INSERT INTO reminder_targets(item,revision,owner,endpoint,shown_at)
SELECT id,revision,owner,COALESCE(delivered_to,target_endpoint),delivered_at
FROM personal_list_items WHERE delivery IN ('pending','delivered') AND COALESCE(delivered_to,target_endpoint) IS NOT NULL;
