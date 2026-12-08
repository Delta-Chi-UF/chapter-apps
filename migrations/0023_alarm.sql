-- Emergency alarm (spring update phase 3b). A, B or F sounds it: every active brother gets a push and a red
-- banner on every screen. Follow-up messages say what to do; All clear ends it. Only one at a time.
CREATE TABLE alarms (
  id INTEGER PRIMARY KEY,
  started_by INTEGER REFERENCES users(id),
  started_at TEXT NOT NULL,
  message TEXT,                 -- the latest instruction ("Leave the house now")
  message_by INTEGER REFERENCES users(id),
  message_at TEXT,
  cleared_by INTEGER REFERENCES users(id),
  cleared_at TEXT
);
CREATE INDEX alarms_open ON alarms(cleared_at);
