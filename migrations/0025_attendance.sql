-- Spring update phase 5: attendance (in-app check-in with a changing code and a location check),
-- who's expected, and cleaning sign-ups.
ALTER TABLE events ADD COLUMN checkin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN checkin_secret TEXT;     -- makes the code that changes every 30 seconds
ALTER TABLE events ADD COLUMN checkin_lat REAL;        -- the event's own check-in spot (else the house)
ALTER TABLE events ADD COLUMN checkin_lng REAL;

-- Brothers assigned to run an event's check-in (they get the code screen).
CREATE TABLE event_runners (
  event_id INTEGER NOT NULL REFERENCES events(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  added_by INTEGER REFERENCES users(id),
  added_at TEXT NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_runners_user ON event_runners(user_id);

-- Who checked in. status: present or late. how: scan, code (typed) or hand (marked by the runner).
CREATE TABLE attendance (
  event_id INTEGER NOT NULL REFERENCES events(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('present','late')),
  checked_in_at TEXT NOT NULL,
  minutes_late INTEGER NOT NULL DEFAULT 0,
  how TEXT NOT NULL CHECK (how IN ('scan','code','hand')),
  distance_m INTEGER,
  marked_by INTEGER REFERENCES users(id),
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX attendance_user ON attendance(user_id);

-- Cleaning sign-ups. The housing team (or A or B) posts a month's days; each day is a mandatory House event.
CREATE TABLE cleaning_months (
  month TEXT PRIMARY KEY,                 -- YYYY-MM
  required INTEGER NOT NULL,              -- days each brother picks
  start_time TEXT NOT NULL,               -- HH:MM
  end_time TEXT NOT NULL,
  posted_by INTEGER REFERENCES users(id),
  posted_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE TABLE cleaning_days (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,              -- YYYY-MM-DD
  cap INTEGER NOT NULL,
  event_id INTEGER REFERENCES events(id),
  leader_id INTEGER REFERENCES users(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX cleaning_days_event ON cleaning_days(event_id);
CREATE TABLE cleaning_signups (
  day_id INTEGER NOT NULL REFERENCES cleaning_days(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (day_id, user_id)
);
CREATE INDEX cleaning_signups_user ON cleaning_signups(user_id);

INSERT OR IGNORE INTO settings (key, value) VALUES ('house_location', '');
INSERT OR IGNORE INTO settings (key, value) VALUES ('checkin_radius', '150');
INSERT OR IGNORE INTO settings (key, value) VALUES ('cleaning_defaults', '{"cap":25,"required":2,"start":"10:00","end":"12:00"}');
