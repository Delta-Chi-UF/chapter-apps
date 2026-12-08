-- Spring update phase 9: the Requests app.
-- Receipts and reimbursements (every brother submits; B and D approve, A too over $100; the D pays
-- personal-payment reimbursements), budgets per semester (A, B and D only), and the two concern forms
-- (brotherhood concern, exec complaint) that only the G reads. Also photos on repair requests.

CREATE TABLE budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  term TEXT NOT NULL,                    -- '2027S' / '2027F'
  name TEXT NOT NULL,
  allocated_cents INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT
);
CREATE INDEX budgets_term ON budgets(term, archived, sort);

CREATE TABLE receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  budget_id INTEGER REFERENCES budgets(id),
  term TEXT NOT NULL,
  item TEXT NOT NULL,
  cost_cents INTEGER NOT NULL,
  method TEXT NOT NULL,                  -- card (chapter card) | personal (his own money: a reimbursement) | other
  purchased_on TEXT NOT NULL,            -- YYYY-MM-DD
  note TEXT,
  needs TEXT NOT NULL,                   -- JSON list of position keys that must approve, e.g. ["B","D"]
  status TEXT NOT NULL DEFAULT 'pending',-- pending | approved | denied | paid (reimbursement paid by the D)
  has_photo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  paid_at TEXT,
  paid_by INTEGER REFERENCES users(id),
  paid_note TEXT,
  deleted_at TEXT
);
CREATE INDEX receipts_user ON receipts(user_id, created_at);
CREATE INDEX receipts_status ON receipts(status, term);
CREATE INDEX receipts_budget ON receipts(budget_id, status);

CREATE TABLE receipt_photos (
  receipt_id INTEGER PRIMARY KEY REFERENCES receipts(id),
  photo TEXT NOT NULL
);

CREATE TABLE receipt_approvals (
  receipt_id INTEGER NOT NULL REFERENCES receipts(id),
  role_key TEXT NOT NULL,                -- the position he approved as (A, B or D)
  user_id INTEGER NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL,                -- approve | deny
  note TEXT,
  at TEXT NOT NULL,
  PRIMARY KEY (receipt_id, role_key)
);

CREATE TABLE concerns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                    -- brotherhood | exec
  user_id INTEGER NOT NULL REFERENCES users(id),
  about TEXT,                            -- who or what it's about (optional)
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',    -- new | seen | closed
  reply TEXT,                            -- the G's answer, shown to the sender
  created_at TEXT NOT NULL,
  seen_at TEXT,
  seen_by INTEGER REFERENCES users(id),
  closed_at TEXT,
  closed_by INTEGER REFERENCES users(id),
  replied_at TEXT,
  replied_by INTEGER REFERENCES users(id)
);
CREATE INDEX concerns_user ON concerns(user_id, created_at);
CREATE INDEX concerns_status ON concerns(status, created_at);

CREATE TABLE housing_repair_photos (
  repair_id INTEGER NOT NULL REFERENCES housing_repairs(id),
  kind TEXT NOT NULL,                    -- before (with the request) | after (when it's done)
  photo TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (repair_id, kind)
);
