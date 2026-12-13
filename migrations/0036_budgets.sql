-- Budgets (Dec 2026, Erik): Requests › Reimbursements becomes Requests › Budgets.
-- Every purchase names a budget and how it was paid (chapter card or his own money; his own money needs a receipt).
-- The D, plus approvers the D names, approve purchases; nothing approves itself. Everyone sees budget progress and a
-- public list (date, amount, budget, what it was for). The D's discrepancy queue compares purchases with the
-- chapter's Wells Fargo transactions, which a scheduled check reads from MyGreek every two days and sends to
-- POST /api/bank/ingest.

-- People the D lets approve purchases (on top of whoever holds D).
CREATE TABLE budget_approvers (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  added_by INTEGER REFERENCES users(id),
  added_at TEXT NOT NULL
);

-- How the D paid a brother back (Zelle, check, Venmo, cash, other).
ALTER TABLE receipts ADD COLUMN paid_how TEXT;
-- The D looked at a purchase in the discrepancy queue and said it's fine without a bank match.
ALTER TABLE receipts ADD COLUMN bank_ok_at TEXT;
ALTER TABLE receipts ADD COLUMN bank_ok_by INTEGER REFERENCES users(id);
ALTER TABLE receipts ADD COLUMN bank_ok_note TEXT;

-- Bank transactions from MyGreek's Transactions register (the Wells Fargo checking account).
CREATE TABLE bank_txns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ext_id TEXT NOT NULL UNIQUE,            -- 'mygreek:<id>' or 'csv:<hash>'
  posted_on TEXT NOT NULL,                -- YYYY-MM-DD
  amount_cents INTEGER NOT NULL,          -- negative = money out
  description TEXT NOT NULL,
  account TEXT,
  receipt_id INTEGER REFERENCES receipts(id), -- the purchase or payback it matches
  matched_how TEXT,                       -- auto | hand
  status TEXT NOT NULL DEFAULT 'open',    -- open | matched | ok (the D says it's fine) | ignored (a rule covers it)
  note TEXT,
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  imported_at TEXT NOT NULL
);
CREATE INDEX bank_txns_status ON bank_txns(status, posted_on);
CREATE INDEX bank_txns_receipt ON bank_txns(receipt_id);

-- Bills the D expects that never go through a purchase request (mortgage, lawn care, utilities).
CREATE TABLE bank_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match TEXT NOT NULL,                    -- case-insensitive text found in the description
  note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- When the discrepancy queue starts counting: nothing before this day is flagged.
INSERT OR IGNORE INTO settings (key, value) VALUES ('bank_check_from', '2027-01-01');
