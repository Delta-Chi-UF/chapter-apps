-- Spring 2027 update, phase 2b: retiring the old calendar addresses (dc-calendar…workers.dev).
-- The old-address Workers stamp this when a logged-in brother uses them, so Admin can see who still has to move.
ALTER TABLE users ADD COLUMN legacy_seen_at TEXT;
