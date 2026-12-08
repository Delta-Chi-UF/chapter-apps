-- Spring 2027 update, phase 2a: member status, the official pledge class list, fresh setup, linking an old account.

-- Member status is separate from the account switch (users.status = active/deactivated).
-- inactive and alumni: no calendar, no notifications, not on expected lists, no fines; they still see members and profiles.
ALTER TABLE users ADD COLUMN member TEXT NOT NULL DEFAULT 'active' CHECK (member IN ('active', 'inactive', 'alumni'));

-- One official pledge class list. users.pledge_class keeps the class name as text so older code keeps working.
CREATE TABLE pledge_classes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL
);
ALTER TABLE users ADD COLUMN pledge_class_id INTEGER;

-- Newest class has the highest sort. A, B and C can add older classes (alumni) or the next one in Admin.
INSERT INTO pledge_classes (name, sort, created_at) VALUES
  ('Alpha Zeta', 10, '2026-12-08T00:00:00.000Z'),
  ('Alpha Eta', 20, '2026-12-08T00:00:00.000Z'),
  ('Alpha Theta', 30, '2026-12-08T00:00:00.000Z'),
  ('Alpha Iota', 40, '2026-12-08T00:00:00.000Z'),
  ('Alpha Kappa', 50, '2026-12-08T00:00:00.000Z'),
  ('Alpha Lambda', 60, '2026-12-08T00:00:00.000Z'),
  ('Alpha Mu', 70, '2026-12-08T00:00:00.000Z'),
  ('Alpha Nu', 80, '2026-12-08T00:00:00.000Z');

-- Exact matches are linked now; everything else is matched by hand in Admin › Pledge classes or picked in setup.
UPDATE users SET pledge_class_id = (SELECT id FROM pledge_classes p WHERE p.name = TRIM(users.pledge_class))
  WHERE pledge_class IS NOT NULL AND EXISTS (SELECT 1 FROM pledge_classes p WHERE p.name = TRIM(users.pledge_class));

-- Fresh setup: a brother whose setup_round is below the setting goes through setup again on his next open.
ALTER TABLE users ADD COLUMN setup_round INTEGER NOT NULL DEFAULT 0;
INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_round', '1');

-- "Link your old account" without the old password: A, B or C approves it.
CREATE TABLE link_requests (
  id INTEGER PRIMARY KEY,
  from_user INTEGER NOT NULL,   -- the new account he is using now (closed after the link)
  into_user INTEGER NOT NULL,   -- the old account he says is his (kept, with all its history)
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  created_at TEXT NOT NULL,
  decided_by INTEGER,
  decided_at TEXT
);
CREATE INDEX link_requests_status ON link_requests(status);
