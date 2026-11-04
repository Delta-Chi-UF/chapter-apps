-- Shared identity tables (users, roles, user_roles, sessions) are app-neutral so the
-- future hub and other chapter apps can reuse them.

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  photo TEXT,
  photo_version INTEGER NOT NULL DEFAULT 0,
  grad_year INTEGER,
  pledge_class TEXT,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','deactivated')),
  notify_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE invites (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  invited_by INTEGER REFERENCES users(id),
  role_ids TEXT,
  created_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE roles (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  can_poll INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id),
  role_id INTEGER NOT NULL REFERENCES roles(id),
  assigned_by INTEGER,
  assigned_at TEXT,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,            -- SHA-256 of the session token; the raw token only lives in the cookie
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  device_label TEXT
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE reset_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  new_password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','expired')),
  decided_by INTEGER,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX reset_requests_status ON reset_requests(status);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  color_hex TEXT NOT NULL,
  default_visibility TEXT NOT NULL DEFAULT 'everyone',
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE role_categories (
  role_id INTEGER NOT NULL REFERENCES roles(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  PRIMARY KEY (role_id, category_id)
);

CREATE TABLE event_series (
  id INTEGER PRIMARY KEY,
  rule TEXT NOT NULL CHECK (rule IN ('weekly','biweekly','monthly')),
  until TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  start_at TEXT NOT NULL,          -- UTC ISO
  end_at TEXT NOT NULL,            -- UTC ISO (exclusive; all-day events end at NY midnight after last day)
  all_day INTEGER NOT NULL DEFAULT 0,
  is_deadline INTEGER NOT NULL DEFAULT 0,
  location TEXT,
  description TEXT,
  mandatory INTEGER NOT NULL DEFAULT 0,
  fine_amount INTEGER,
  visibility TEXT NOT NULL DEFAULT 'everyone' CHECK (visibility IN ('everyone','exec')),
  series_id INTEGER REFERENCES event_series(id),
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT,
  deleted_at TEXT
);
CREATE INDEX events_range ON events(start_at, end_at);
CREATE INDEX events_series ON events(series_id);

CREATE TABLE school_days (
  date TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('no_class','reading','finals')),
  label TEXT
);

CREATE TABLE groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE group_members (
  group_id INTEGER NOT NULL REFERENCES groups(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE polls (
  id INTEGER PRIMARY KEY,
  question TEXT NOT NULL,
  multi_select INTEGER NOT NULL DEFAULT 0,
  anonymous INTEGER NOT NULL DEFAULT 0,
  deadline TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  closed_at TEXT,
  deleted_at TEXT
);

CREATE TABLE poll_options (
  id INTEGER PRIMARY KEY,
  poll_id INTEGER NOT NULL REFERENCES polls(id),
  label TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX poll_options_poll ON poll_options(poll_id);

CREATE TABLE poll_votes (
  poll_id INTEGER NOT NULL REFERENCES polls(id),
  option_id INTEGER NOT NULL REFERENCES poll_options(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (poll_id, option_id, user_id)
);

CREATE TABLE availability_requests (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  day_start INTEGER NOT NULL,      -- minutes after midnight, NY time
  day_end INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  closed_at TEXT
);

-- slot_start: 'YYYY-MM-DDTHH:MM' (NY wall time) for requests, 'D-HH:MM' (0=Sun) for standing availability
CREATE TABLE availability_slots (
  request_id INTEGER NOT NULL DEFAULT 0,  -- 0 = standing availability
  user_id INTEGER NOT NULL REFERENCES users(id),
  slot_start TEXT NOT NULL,
  PRIMARY KEY (request_id, user_id, slot_start)
);

CREATE TABLE availability_responses (
  request_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (request_id, user_id)
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT,
  audience TEXT NOT NULL,          -- JSON {type, value, label}
  kind TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','sent','canceled')),
  scheduled_for TEXT,
  sent_at TEXT,
  sent_by INTEGER,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  push_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX notifications_due ON notifications(status, scheduled_for);

CREATE TABLE notification_recipients (
  notification_id INTEGER NOT NULL REFERENCES notifications(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  read_at TEXT,
  PRIMARY KEY (notification_id, user_id)
);
CREATE INDEX notification_recipients_user ON notification_recipients(user_id);

CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

-- before_json / after_json hold aligned arrays of row snapshots: [{t: table, k: {key}, r: row|null}]
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  category_id INTEGER,
  before_json TEXT,
  after_json TEXT,
  summary TEXT NOT NULL,
  undoable INTEGER NOT NULL DEFAULT 0,
  reverts_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_created ON audit_log(created_at);
CREATE INDEX audit_entity ON audit_log(entity_type, entity_id);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
