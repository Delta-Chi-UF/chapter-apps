-- Housing app › Repairs: brothers report what broke, the housing team approves, assigns and fixes it.
--   pending  submitted, waiting for the housing team (only the brother who sent it and the team see it)
--   open     approved: on the repair list everyone sees
--   done     fixed (closed_by = who pressed Done)
--   denied   turned down (closed_by = who denied it)
-- Done and denied rows are kept (they're tiny); the History screen shows the last 21 days and can bring one back.
-- A brother cancelling his own pending request deletes the row.
CREATE TABLE housing_repairs (
  id INTEGER PRIMARY KEY,
  body TEXT NOT NULL,                      -- "What broke and where", up to 120 characters
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'open', 'done', 'denied')),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  approved_by INTEGER REFERENCES users(id),
  approved_at TEXT,
  assigned_to INTEGER REFERENCES users(id),
  assigned_by INTEGER REFERENCES users(id),
  assigned_at TEXT,
  closed_by INTEGER REFERENCES users(id),
  closed_at TEXT
);
CREATE INDEX housing_repairs_status ON housing_repairs(status, created_at);
CREATE INDEX housing_repairs_closed ON housing_repairs(closed_at);
