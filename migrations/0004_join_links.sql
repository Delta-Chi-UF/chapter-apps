-- Shareable join links (tokens live in settings as join_brother / join_exec).
-- Positions picked through the exec link wait here until A, B or C approves them.
CREATE TABLE role_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  role_id INTEGER NOT NULL REFERENCES roles(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  decided_by INTEGER,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX role_requests_status ON role_requests(status);
