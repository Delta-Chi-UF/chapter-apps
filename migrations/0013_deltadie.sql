-- Delta Die app: the chapter die league (teams of three, games to 21 win by 2, best-of-3 playoff series).
-- Moved in from deltadie.netlify.app (Supabase project wtsbseyqkyesptswtpfe) by scripts/import-deltadie.mjs.
-- Every id is the old site's uuid, kept as text, so games, stat lines, approvals and bracket seeds still line up.
-- Standings, Elo, player totals and the bracket are computed from the games (shared/deltadie.js), never stored.
-- No foreign keys between deltadie tables so undo can restore rows in any order.

-- The season (one row). divisions, locations and bracket_seeds are JSON arrays.
-- A custom bracket's seeds start with the all-zero uuid, then every first-round spot in draw order (null = bye).
CREATE TABLE deltadie_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  season_name TEXT,
  starts_on TEXT,
  weeks INTEGER NOT NULL DEFAULT 8,
  current_week INTEGER NOT NULL DEFAULT 1,
  playoff_teams INTEGER NOT NULL DEFAULT 8,
  divisions TEXT NOT NULL DEFAULT '[]',
  locations TEXT NOT NULL DEFAULT '[]',
  bracket_locked INTEGER NOT NULL DEFAULT 0,
  bracket_seeds TEXT,
  share_url TEXT,
  scorer_sheet_url TEXT,
  league_day TEXT,
  commish_contacts TEXT,
  stats_from TEXT,
  extra TEXT,
  updated_at TEXT
);

CREATE TABLE deltadie_teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  division TEXT,
  color TEXT,
  color2 TEXT,
  captain_id TEXT,
  extra TEXT,
  created_at TEXT NOT NULL
);

-- The roster. user_id links a name to a main app account (by email or name, or "This is me").
-- role 'admin' = commissioner (A, B and C always are). autolink = 0 once a link was removed by hand.
-- old_auth_id is the old site's login id, kept for the record only.
CREATE TABLE deltadie_players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  active INTEGER NOT NULL DEFAULT 1,
  team_id TEXT,
  user_id INTEGER REFERENCES users(id),
  autolink INTEGER NOT NULL DEFAULT 1,
  old_auth_id TEXT,
  extra TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX deltadie_players_user ON deltadie_players(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX deltadie_players_team ON deltadie_players(team_id);

-- status: assigned (time not confirmed) | scheduled | disputed | played | forfeit | cancelled.
-- proposed_home/away: a captain's reported score waiting for the commissioner.
CREATE TABLE deltadie_games (
  id TEXT PRIMARY KEY,
  week INTEGER,
  home_id TEXT,
  away_id TEXT,
  status TEXT NOT NULL DEFAULT 'assigned',
  proposed_time TEXT,
  confirmed_time TEXT,
  location TEXT,
  play_by TEXT,
  home_score INTEGER,
  away_score INTEGER,
  winner_team_id TEXT,
  is_playoff INTEGER NOT NULL DEFAULT 0,
  round INTEGER,
  slot INTEGER,
  proposed_home INTEGER,
  proposed_away INTEGER,
  proposed_by TEXT,
  proposed_at TEXT,
  entered_by TEXT,
  entered_at TEXT,
  notes TEXT,
  extra TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX deltadie_games_week ON deltadie_games(week);

-- One stat line per player per game. legacy holds the old tally columns (sinks, cup hits, catches...) as JSON.
CREATE TABLE deltadie_game_stats (
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  assists INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  fifas INTEGER NOT NULL DEFAULT 0,
  legacy TEXT,
  PRIMARY KEY (game_id, player_id)
);

-- "Can you make this time?" One answer per player per game. approved: NULL no answer, 1 yes, 0 no.
CREATE TABLE deltadie_approvals (
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  approved INTEGER,
  responded_at TEXT,
  counter_time TEXT,
  PRIMARY KEY (game_id, player_id)
);

-- A brother's availability, written in his own words, one note per week (week_start = that Monday).
CREATE TABLE deltadie_notes (
  player_id TEXT NOT NULL,
  week_start TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  by_admin INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  PRIMARY KEY (player_id, week_start)
);

-- Player and team photos (small JPEG data URLs). kind: 'brother' or 'team'.
CREATE TABLE deltadie_photos (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'brother',
  data TEXT NOT NULL,
  updated_at TEXT
);

-- Finished seasons: a frozen JSON copy of the standings, bracket and every game.
CREATE TABLE deltadie_history (
  id TEXT PRIMARY KEY,
  season_name TEXT,
  data TEXT NOT NULL,
  archived_at TEXT
);

-- Kept from the old site for the record; no screen uses them now.
-- votes: the old weekly power-ranking ballots. old_availability: the old half-hour grids (one 36-character string per day).
CREATE TABLE deltadie_votes (
  voter_id TEXT PRIMARY KEY,
  week INTEGER,
  players TEXT,
  teams TEXT,
  updated_at TEXT
);
CREATE TABLE deltadie_old_availability (
  player_id TEXT PRIMARY KEY,
  free TEXT,
  ex TEXT,
  confirmed_week TEXT,
  updated_at TEXT
);
