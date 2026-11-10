-- Resources app: exec positions, committees, forms and chapter info, all in one searchable list.
-- kind: 'people' (an exec position or committee, with members), 'form' (a link to fill out), 'info' (anything else).
-- keywords: hidden search phrases (other ways brothers might ask for this item), one per line or comma separated.
CREATE TABLE resources_items (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('people', 'form', 'info')),
  section TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT,
  keywords TEXT NOT NULL DEFAULT '',
  exec_only INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT
);

-- Who holds a position or sits on a committee. Either a brother's account (user_id) or a typed name.
-- No foreign key on item_id so undo can restore rows in any order; orphans are ignored by the app.
CREATE TABLE resources_members (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL,
  user_id INTEGER REFERENCES users(id),
  name TEXT,
  label TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX resources_members_item ON resources_members(item_id);

-- Searches that found nothing, so A/B/C can add the missing words. No user is stored.
CREATE TABLE resources_misses (
  q TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 1,
  last_at TEXT NOT NULL
);
