-- "Pick a time" polls: options can carry a start/end time.
ALTER TABLE polls ADD COLUMN kind TEXT NOT NULL DEFAULT 'question';
ALTER TABLE poll_options ADD COLUMN starts_at TEXT;
ALTER TABLE poll_options ADD COLUMN ends_at TEXT;
