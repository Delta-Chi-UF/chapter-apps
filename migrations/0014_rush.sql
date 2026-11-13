-- Rush app: PNMs from the welcome desk, brother ratings and notes, interview room queues,
-- rush roles (top admin, admin, interviewer, runner, walk-out committee, bid giver).
-- The house map, rules and open/closed state live in `settings` (rush_layout, rush_config, rush_open, rush_open_at, rush_prepared).

CREATE TABLE rush_pnms (
  id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT,
  instagram TEXT,
  hometown TEXT,
  high_school TEXT,
  major TEXT,
  grad_year TEXT,
  thumb TEXT,                                  -- 240px JPEG data URL, at most 60 KB
  photo_version INTEGER NOT NULL DEFAULT 0,
  dedupe_key TEXT NOT NULL UNIQUE,             -- phone digits, else ig:<handle>, else nm:<first|last>
  -- active | walkout (on the walk-out list) | walked_out | decision (top admins decide) | chapter (chapter decision)
  -- | bid (waiting for the bid giver) | holding (accepted, in the holding room) | accepted (rang the bell) | declined
  status TEXT NOT NULL DEFAULT 'active',
  status_at TEXT,
  status_by INTEGER,
  in_house INTEGER NOT NULL DEFAULT 0,
  interests TEXT NOT NULL DEFAULT '[]',        -- tags pulled from brothers' notes
  interests_hidden TEXT NOT NULL DEFAULT '[]', -- tags an admin removed
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX rush_pnms_status ON rush_pnms(status);

CREATE TABLE rush_photos (
  pnm_id INTEGER PRIMARY KEY REFERENCES rush_pnms(id) ON DELETE CASCADE,
  data TEXT NOT NULL                           -- 800px JPEG data URL
);

CREATE TABLE rush_ratings (
  pnm_id INTEGER NOT NULL REFERENCES rush_pnms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 5),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pnm_id, user_id)
);
CREATE INDEX rush_ratings_user ON rush_ratings(user_id, updated_at);

CREATE TABLE rush_comments (
  pnm_id INTEGER NOT NULL REFERENCES rush_pnms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pnm_id, user_id)
);

CREATE TABLE rush_looks (
  pnm_id INTEGER NOT NULL REFERENCES rush_pnms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 10),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pnm_id, user_id)
);

CREATE TABLE rush_roles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  role TEXT NOT NULL,                          -- top | admin | interviewer | runner | walkout | bidder
  room TEXT,                                   -- map room id, for interviewers and runners
  lead INTEGER NOT NULL DEFAULT 0,             -- the interviewer who runs the room in the app
  updated_by INTEGER,
  updated_at TEXT NOT NULL
);

CREATE TABLE rush_queue (
  id INTEGER PRIMARY KEY,
  pnm_id INTEGER NOT NULL REFERENCES rush_pnms(id) ON DELETE CASCADE,
  room TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',        -- queued | fetching | active | rating | closed | removed
  outcome TEXT,
  added_by INTEGER,
  added_at TEXT NOT NULL,
  go_at TEXT,
  started_at TEXT,
  done_at TEXT,
  closed_at TEXT
);
CREATE INDEX rush_queue_room ON rush_queue(room, state);
CREATE INDEX rush_queue_pnm ON rush_queue(pnm_id);

CREATE TABLE rush_interview_ratings (
  queue_id INTEGER NOT NULL REFERENCES rush_queue(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 5),
  created_at TEXT NOT NULL,
  PRIMARY KEY (queue_id, user_id)
);

CREATE TABLE rush_assignments (
  pnm_id INTEGER NOT NULL REFERENCES rush_pnms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  active INTEGER NOT NULL DEFAULT 1,
  reason TEXT,
  assigned_by INTEGER,
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (pnm_id, user_id)
);

-- Who has the app open tonight, for the "you haven't rated in 30 minutes" push.
CREATE TABLE rush_presence (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  last_seen TEXT NOT NULL,
  last_rated_at TEXT,
  last_nudge_at TEXT
);

CREATE TABLE rush_signup_log (
  id INTEGER PRIMARY KEY,
  received_at TEXT NOT NULL,
  name TEXT,
  outcome TEXT,
  pnm_id INTEGER
);

-- Zack is the first top admin; he assigns everyone else in the app.
INSERT INTO rush_roles (user_id, role, updated_at)
SELECT id, 'top', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users WHERE lower(email) = 'zfarbstein@gmail.com';
