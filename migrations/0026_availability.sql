-- Spring update phase 6: availability heatmap.
-- Class schedules (imported by A from a CSV, fixed by hand in Profile), linked calendars (Google/iPhone for busy
-- times, Canvas for exams) and what was read from them. Only busy times are kept from linked calendars, never names.

CREATE TABLE class_schedules (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 6),      -- 0 = Monday
  start_time TEXT NOT NULL,                              -- HH:MM, New York time
  end_time TEXT NOT NULL,
  label TEXT,                                            -- e.g. STA 2023
  source TEXT NOT NULL DEFAULT 'hand' CHECK (source IN ('import', 'hand')),
  created_at TEXT NOT NULL
);
CREATE INDEX class_schedules_user ON class_schedules(user_id);

CREATE TABLE linked_calendars (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('busy', 'canvas')),
  url TEXT NOT NULL,                                     -- secret; never sent back to any phone
  host TEXT NOT NULL,
  last_fetched_at TEXT,
  last_ok_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX linked_calendars_user ON linked_calendars(user_id);

CREATE TABLE busy_blocks (
  calendar_id INTEGER NOT NULL REFERENCES linked_calendars(id),
  user_id INTEGER NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL
);
CREATE INDEX busy_blocks_user ON busy_blocks(user_id, start_at);
CREATE INDEX busy_blocks_cal ON busy_blocks(calendar_id);
CREATE INDEX busy_blocks_start ON busy_blocks(start_at);

CREATE TABLE exams (
  calendar_id INTEGER NOT NULL REFERENCES linked_calendars(id),
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL,                                    -- YYYY-MM-DD, New York
  start_at TEXT
);
CREATE INDEX exams_date ON exams(date);
CREATE INDEX exams_cal ON exams(calendar_id);
