-- Family tree (spring update phase 10). Everyone on the tree is a tree_people row: a brother with an
-- account (user_id; name and pledge class come from his profile) or a typed name for older brothers and
-- alumni who aren't in the app. big_id = his big. Changes come in as tree_changes: one draft per brother,
-- submitted to A, B and C, applied to tree_people only when approved.
CREATE TABLE tree_people (
  id INTEGER PRIMARY KEY,
  user_id INTEGER UNIQUE,
  name TEXT,
  pledge_class TEXT,
  big_id INTEGER,
  src TEXT,              -- 'c<change id>:n:<n>' for a typed name added by an approved change
  created_by INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX tree_people_big ON tree_people(big_id);
CREATE INDEX tree_people_src ON tree_people(src);

CREATE TABLE tree_changes (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',   -- draft, submitted, approving, approved, denied
  items TEXT NOT NULL DEFAULT '[]',
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  submitted_at TEXT,
  decided_at TEXT,
  decided_by INTEGER,
  decision_note TEXT
);
CREATE INDEX tree_changes_status ON tree_changes(status, submitted_at);
CREATE INDEX tree_changes_user ON tree_changes(user_id, status);
