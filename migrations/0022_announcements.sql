-- Announcements app (spring update phase 3): Important (A and B post; every post pushes everyone)
-- and Bulletin (any position holder plus brothers A or B add; no pushes except the unseen reminder).

CREATE TABLE posts (
  id INTEGER PRIMARY KEY,
  board TEXT NOT NULL CHECK (board IN ('important', 'bulletin')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT,
  poll_id INTEGER REFERENCES polls(id),
  has_photo INTEGER NOT NULL DEFAULT 0,
  photo_version INTEGER NOT NULL DEFAULT 0,
  ack INTEGER NOT NULL DEFAULT 0,          -- shows a Got it button (Important)
  newsletter INTEGER NOT NULL DEFAULT 0,   -- the Monday newsletter: on top of Important the day it is posted
  pinned_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  edited_at TEXT,
  deleted_at TEXT
);
CREATE INDEX posts_board ON posts(board, created_at);

CREATE TABLE post_photos (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id),
  data TEXT NOT NULL
);

-- Who has seen (and tapped Got it on) each Important post.
CREATE TABLE post_seen (
  post_id INTEGER NOT NULL REFERENCES posts(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  seen_at TEXT NOT NULL,
  acked_at TEXT,
  PRIMARY KEY (post_id, user_id)
);

-- Brothers without a position whom A or B let post on the Bulletin.
CREATE TABLE bulletin_posters (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  added_by INTEGER,
  added_at TEXT NOT NULL
);

-- Bulletin: when he last opened it, and when the "new on the bulletin" reminder last went to him.
ALTER TABLE users ADD COLUMN bulletin_seen_at TEXT;
ALTER TABLE users ADD COLUMN bulletin_nudged_at TEXT;

INSERT OR IGNORE INTO settings (key, value) VALUES ('bulletin_nudge_hours', '48');
