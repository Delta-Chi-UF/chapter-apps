-- Spring update phase 4: more on events.
-- Reminder push (minutes before), the event-day banner (from a NY time of day until it starts), "Can you make it?",
-- sober monitors needed, the exec-only checklist notes and the event type it started from.
ALTER TABLE events ADD COLUMN reminder_min INTEGER;
ALTER TABLE events ADD COLUMN reminder_sent_at TEXT;
ALTER TABLE events ADD COLUMN banner_at TEXT;          -- 'HH:MM' New York time on the day it starts
ALTER TABLE events ADD COLUMN banner_sent_at TEXT;
ALTER TABLE events ADD COLUMN rsvp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN sober_needed INTEGER;
ALTER TABLE events ADD COLUMN notes TEXT;             -- Checklist & notes (exec only)
ALTER TABLE events ADD COLUMN type_id INTEGER;
CREATE INDEX events_reminders ON events(start_at) WHERE deleted_at IS NULL AND (reminder_min IS NOT NULL OR banner_at IS NOT NULL);

-- Saved event types per category: a template that fills in the event form.
CREATE TABLE event_types (
  id INTEGER PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  name TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT
);
CREATE INDEX event_types_cat ON event_types(category_id);

-- Checklist items on an event (exec see them; the owner, A, B and F check them off).
CREATE TABLE event_checklist (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id),
  text TEXT NOT NULL,
  due_date TEXT,                 -- YYYY-MM-DD; the owner gets a push that morning if it isn't done
  done_at TEXT,
  done_by INTEGER REFERENCES users(id),
  reminded_at TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX event_checklist_event ON event_checklist(event_id);
CREATE INDEX event_checklist_due ON event_checklist(due_date) WHERE done_at IS NULL AND reminded_at IS NULL;

-- Sober monitors (the F assigns them on Brotherhood, Social and Recruitment events).
CREATE TABLE event_sober (
  event_id INTEGER NOT NULL REFERENCES events(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  added_by INTEGER REFERENCES users(id),
  added_at TEXT NOT NULL,
  reminded_at TEXT,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_sober_user ON event_sober(user_id);

-- "Can you make it?" answers.
CREATE TABLE event_rsvps (
  event_id INTEGER NOT NULL REFERENCES events(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  answer TEXT NOT NULL CHECK (answer IN ('yes','no')),
  answered_at TEXT NOT NULL,
  PRIMARY KEY (event_id, user_id)
);

-- Event photos (any brother adds; exec or the uploader deletes). data and thumb are JPEG data URLs.
CREATE TABLE event_photos (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id),
  data TEXT NOT NULL,
  thumb TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX event_photos_event ON event_photos(event_id);

-- Calendar sync options: only his own events, and an alert before each one.
ALTER TABLE calendar_feeds ADD COLUMN mine_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE calendar_feeds ADD COLUMN alert_min INTEGER;

-- "Can you make it?" on Important posts: the answer is kept with the seen row.
ALTER TABLE posts ADD COLUMN rsvp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE post_seen ADD COLUMN answer TEXT;

-- The master checklist big events start from. days = days before the event; business = count weekdays only.
INSERT OR IGNORE INTO settings (key, value) VALUES ('event_checklist_master', '[{"text":"GatorConnect event permit","days":21,"business":true},{"text":"Risk management plan to SFL","days":7,"business":false},{"text":"Sober monitors picked","days":3,"business":false}]');
