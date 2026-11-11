-- Events for specific people: a JSON array of user ids, or NULL for the normal Everyone / Exec only rule.
-- A people-only event is seen by those people, the brother who made it, and exec.
ALTER TABLE events ADD COLUMN people TEXT;
