-- Brothers can ask to join with any email from "Create your account". No account exists until A, B or C approves.
CREATE TABLE join_requests (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  created_at TEXT NOT NULL,
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT
);
CREATE INDEX join_requests_status ON join_requests(status);
CREATE UNIQUE INDEX join_requests_one_pending ON join_requests(email) WHERE status = 'pending';
