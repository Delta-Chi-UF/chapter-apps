-- Housing app › Cleaning. The H, Internal H and External H keep the lists of pledge classes and rooms,
-- assign rooms to pledge classes, and post it. A posting shows on the Cleaning tab for 24 hours.
CREATE TABLE housing_classes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- e.g. Alpha Mu
  sort INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE housing_rooms (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- e.g. Kitchen
  sort INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- The current assignments (what the last posting said). The Edit screen starts from these.
-- A room can go to more than one pledge class.
CREATE TABLE housing_assignments (
  class_id INTEGER NOT NULL REFERENCES housing_classes(id) ON DELETE CASCADE,
  room_id INTEGER NOT NULL REFERENCES housing_rooms(id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, room_id)
);

-- Every posting, frozen as posted (names, not ids), so later list changes don't rewrite it.
-- classes_json: [{"name": "Alpha Mu", "rooms": ["Kitchen", "2nd floor bathroom"]}, ...]
CREATE TABLE housing_postings (
  id INTEGER PRIMARY KEY,
  classes_json TEXT NOT NULL,
  posted_by INTEGER NOT NULL REFERENCES users(id),
  posted_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX housing_postings_expires ON housing_postings(expires_at);
