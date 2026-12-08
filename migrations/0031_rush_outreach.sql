-- Rush outreach (spring update phase 12; for summer/fall 2027). Each outreach committee member works his own
-- list of PNMs; top admins assign PNMs from the pool (owner_id NULL), star them, and pick the committee.
CREATE TABLE rush_outreach_team (
  user_id INTEGER PRIMARY KEY,
  added_by INTEGER,
  added_at TEXT NOT NULL
);

CREATE TABLE rush_leads (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  instagram TEXT,            -- normIg(): lowercase, no @
  phone TEXT,                -- normPhone(): 10 digits
  hometown TEXT,
  high_school TEXT,
  followed INTEGER NOT NULL DEFAULT 0,
  contacted INTEGER NOT NULL DEFAULT 0,
  groupme INTEGER NOT NULL DEFAULT 0,
  lead TEXT NOT NULL DEFAULT '',   -- '', hot, warm, cold
  comments TEXT,
  owner_id INTEGER,          -- whose list; NULL = the pool
  starred INTEGER NOT NULL DEFAULT 0,
  pnm_id INTEGER,            -- the rush_pnms row once he signs in at the house
  added_by INTEGER,
  created_at TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT,
  deleted_at TEXT
);
CREATE INDEX rush_leads_owner ON rush_leads(owner_id, deleted_at);
CREATE INDEX rush_leads_ig ON rush_leads(instagram);
CREATE INDEX rush_leads_phone ON rush_leads(phone);
