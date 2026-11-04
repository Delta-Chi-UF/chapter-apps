-- Personal calendar subscription links (Google Calendar, iPhone Calendar).
-- One secret link per brother; resetting it replaces the token, so the old link stops working.
CREATE TABLE calendar_feeds (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_fetched_at TEXT
);
