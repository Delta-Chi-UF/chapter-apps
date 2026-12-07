-- Pool app: Erik Sandler's ranked 1v1 pool ladder (worker/apps/pool/pool.html, served at /pool).
-- Only players, the match log and the season list are stored. Elo, ranks and skill are replayed from the matches
-- on every phone, so editing or deleting a match fixes everyone.

-- id is the app's own text id: 'user-<users.id>' for a brother who joined himself, a random id for a name typed in search.
CREATE TABLE pool_players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created INTEGER NOT NULL,          -- ms since epoch, as the app sends it
  user_id INTEGER,                   -- set when id is 'user-<id>'
  created_by INTEGER,
  created_at TEXT NOT NULL
);

-- side_a / side_b are JSON arrays of player ids (always one each today; arrays leave room for 2v2).
CREATE TABLE pool_matches (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,               -- ms since epoch; matches are replayed in this order
  season INTEGER NOT NULL DEFAULT 0, -- season index (pool_meta.si when played)
  side_a TEXT NOT NULL,
  side_b TEXT NOT NULL,
  winner TEXT NOT NULL CHECK (winner IN ('a', 'b')),
  balls_left INTEGER,                -- balls the loser still had, 0 to 7
  logged_by INTEGER,
  created_at TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT
);
CREATE INDEX pool_matches_ts ON pool_matches(ts);

-- One row: the current season's name and index, and the finished seasons as JSON [{i, name, ended}].
CREATE TABLE pool_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  season TEXT NOT NULL,
  si INTEGER NOT NULL DEFAULT 0,
  past_seasons TEXT NOT NULL DEFAULT '[]'
);
INSERT INTO pool_meta (id, season, si, past_seasons) VALUES (1, 'Spring 2027', 0, '[]');
