-- Spring update phase 8: fines and dues.
-- The C runs fines: the app drafts them from attendance, he checks excuses, posts them and they show on each
-- brother's Profile with a 1-week appeal window (decided by the Finance Committee). Payments happen only in
-- MyGreek; the C or D uploads MyGreek's payments report and balances update here.

-- Fines in whole dollars. status: draft (only the C sees it) → posted (the brother sees it, can appeal for a week)
-- → paid, or void (excused, appeal granted, removed). free = the bylaws' one free chapter absence or tardy per
-- semester, kept so the next one isn't free too.
CREATE TABLE fines (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  event_id INTEGER REFERENCES events(id),
  kind TEXT NOT NULL CHECK (kind IN ('missed','late','cleaning','short','manual')),
  chapter INTEGER NOT NULL DEFAULT 0,       -- a chapter meeting (one free miss and one free tardy a semester)
  term TEXT NOT NULL,                       -- 2027S / 2027F, for the per-semester counts
  reason TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','paid','void','free')),
  note TEXT,                                -- why it was changed or voided
  dedupe TEXT UNIQUE,                       -- drafting never makes the same fine twice
  created_by INTEGER REFERENCES users(id),  -- null = drafted by the app
  created_at TEXT NOT NULL,
  posted_by INTEGER REFERENCES users(id),
  posted_at TEXT,
  batch_id INTEGER,
  paid_at TEXT,
  paid_how TEXT,                            -- report (MyGreek upload) or hand
  paid_by INTEGER REFERENCES users(id),
  void_by INTEGER REFERENCES users(id),
  void_at TEXT,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT
);
CREATE INDEX fines_user ON fines(user_id, status);
CREATE INDEX fines_status ON fines(status);
CREATE INDEX fines_event ON fines(event_id);

-- Each time the C posts fines: the list for MyGreek (name, amount, reason) comes from here.
CREATE TABLE fine_batches (
  id INTEGER PRIMARY KEY,
  posted_by INTEGER REFERENCES users(id),
  posted_at TEXT NOT NULL,
  count INTEGER NOT NULL,
  total INTEGER NOT NULL
);

-- Excuse button on mandatory events, open until the event starts. The C decides every one.
CREATE TABLE excuses (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK (reason IN ('class','test','other')),
  note TEXT NOT NULL,
  photo TEXT,                               -- documentation (JPEG data URL), seen by him and the C, A, B
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT,
  decided_note TEXT,
  UNIQUE (event_id, user_id)
);
CREATE INDEX excuses_status ON excuses(status);
CREATE INDEX excuses_user ON excuses(user_id);

-- One appeal per fine, within a week of posting. The Finance Committee decides.
CREATE TABLE fine_appeals (
  id INTEGER PRIMARY KEY,
  fine_id INTEGER NOT NULL UNIQUE REFERENCES fines(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','upheld','reduced','voided')),
  created_at TEXT NOT NULL,
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT,
  decided_note TEXT,
  old_amount INTEGER,
  new_amount INTEGER
);
CREATE INDEX fine_appeals_status ON fine_appeals(status);

-- MyGreek payments reports uploaded by the C or D.
CREATE TABLE money_reports (
  id INTEGER PRIMARY KEY,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  file_name TEXT,
  as_of TEXT NOT NULL,                      -- the report's date (YYYY-MM-DD)
  people INTEGER NOT NULL,
  payments INTEGER NOT NULL,
  fines_paid INTEGER NOT NULL
);
-- Payments from the reports (the payment log on Profile). Amounts in cents.
CREATE TABLE money_payments (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  cents INTEGER NOT NULL,
  paid_on TEXT NOT NULL,
  description TEXT,
  report_id INTEGER REFERENCES money_reports(id),
  dedupe TEXT NOT NULL UNIQUE
);
CREATE INDEX money_payments_user ON money_payments(user_id);
-- Each brother's MyGreek balance from the latest report that had one. Amounts in cents.
CREATE TABLE money_balances (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  balance_cents INTEGER NOT NULL,
  past_due_cents INTEGER,
  as_of TEXT NOT NULL,
  report_id INTEGER REFERENCES money_reports(id)
);
-- An extension from the D keeps him out of arrears (red flag) until the date.
CREATE TABLE money_extensions (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  until TEXT NOT NULL,
  note TEXT,
  granted_by INTEGER REFERENCES users(id),
  granted_at TEXT NOT NULL
);
-- Reminders for dues deadlines and rent / meal plan due dates. audience: all actives or brothers in the house.
CREATE TABLE money_deadlines (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  due_on TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all','house')),
  days_before INTEGER NOT NULL DEFAULT 3,
  sent_before_at TEXT,
  sent_day_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

ALTER TABLE events ADD COLUMN fines_drafted_at TEXT;
ALTER TABLE cleaning_months ADD COLUMN short_drafted_at TEXT;
ALTER TABLE users ADD COLUMN in_house INTEGER NOT NULL DEFAULT 0;

-- Fines go live a week after launch (attendance is tracked from day one). The C can change the date.
INSERT OR IGNORE INTO settings (key, value) VALUES ('fines_from', '2027-01-18');
INSERT OR IGNORE INTO settings (key, value) VALUES ('mygreek_url', 'https://app.mygreek.us');
-- UF spring 2027: half of dues by Mar 3, the rest by the last day of classes (Apr 21).
INSERT INTO money_deadlines (title, due_on, audience, days_before, created_at) VALUES
  ('Half of your spring dues', '2027-03-03', 'all', 3, '2026-12-07T00:00:00.000Z'),
  ('The rest of your spring dues (by 5 PM)', '2027-04-21', 'all', 3, '2026-12-07T00:00:00.000Z');
