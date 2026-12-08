-- Spring update phase 7: Rush night rebuilt from the Rush notes (Dec 7, 2026).

-- Top admins star a PNM ("we want this guy") and set an informal contact (shows on his profile, sends nothing).
ALTER TABLE rush_pnms ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rush_pnms ADD COLUMN contact_id INTEGER;
ALTER TABLE rush_pnms ADD COLUMN contact_at TEXT;
-- When the bid runner brought him into the bid room (status 'bid').
ALTER TABLE rush_pnms ADD COLUMN bid_in_at TEXT;

-- The holding room is now the waiting room. Status 'holding' now means: has his bid, deciding until the end of the week.
UPDATE rush_pnms SET status = 'waiting' WHERE status = 'holding';
UPDATE settings SET value = replace(replace(replace(replace(value,
  '"use":"holding"', '"use":"waiting"'), '"title":"Holding"', '"title":"Waiting room"'),
  '"use":"bell"', '"use":"bid"'), '"title":"Bell"', '"title":"Bid room"')
WHERE key = 'rush_layout';
UPDATE settings SET value = '0' WHERE key = 'rush_prepared';

-- Pre-rush ratings (admins and top admins, before the first rush night). Shown only in the pre-rush view of a profile.
CREATE TABLE rush_pre_ratings (
  pnm_id INTEGER NOT NULL REFERENCES rush_pnms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 5),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pnm_id, user_id)
);

-- Activity log: every decision on rush night, with what Undo puts back and who was notified (they get a "never mind").
CREATE TABLE rush_actions (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  user_id INTEGER,
  pnm_id INTEGER,
  kind TEXT NOT NULL,          -- status | flag | bell | star | contact | queue
  to_status TEXT,
  summary TEXT NOT NULL,
  undo TEXT,                   -- JSON {ids, cols, expect}; NULL = can't be undone
  told TEXT,                   -- JSON list of user ids that got a push
  undone_at TEXT,
  undone_by INTEGER
);
CREATE INDEX rush_actions_at ON rush_actions(at);
CREATE INDEX rush_actions_pnm ON rush_actions(pnm_id);
