-- Round 2: frat families. Four fixed families, each with a patriarch (a brother's account) and a background
-- (a photo or a plain color). A line belongs to a frat family through the person at the top of it:
-- tree_people.family_id is read only on the top person; everyone under him inherits it.
CREATE TABLE frat_families (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort INTEGER NOT NULL DEFAULT 0,
  patriarch_id INTEGER,
  bg_color TEXT,
  bg_photo_id INTEGER,     -- frat_family_photos.id; NULL = use bg_color
  updated_at TEXT
);
INSERT INTO frat_families (id, name, sort, bg_color) VALUES
  (1, 'Tau Rho Beta', 1, '#7a5230'),
  (2, 'Bullseye', 2, '#a8322d'),
  (3, 'Target', 3, '#2f5f8f'),
  (4, 'BDB', 4, '#3d6b45');

-- Every background photo ever set is kept, so undo can put an old one back. JPEG data URLs.
CREATE TABLE frat_family_photos (
  id INTEGER PRIMARY KEY,
  family_id INTEGER NOT NULL,
  photo TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL
);

ALTER TABLE tree_people ADD COLUMN family_id INTEGER;
