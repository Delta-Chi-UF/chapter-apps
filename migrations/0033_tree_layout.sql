-- Family tree: A, B and C fine-tune how the tree is drawn (frat family pages and lines).
-- One row per brother whose spot differs from the automatic layout. Keys are the ones GET /api/tree uses.
CREATE TABLE tree_layout (
  key TEXT PRIMARY KEY,           -- 'u:<user id>' or 'p:<tree_people id>'
  dx INTEGER NOT NULL DEFAULT 0,  -- moves him and everyone under him sideways (px)
  gap INTEGER NOT NULL DEFAULT 0, -- extra space between his littles (px)
  down INTEGER NOT NULL DEFAULT 0,-- longer (or shorter) lines down to his littles (px)
  ord INTEGER,                    -- his place among his big's littles, left to right (NULL = by name)
  updated_by INTEGER,
  updated_at TEXT
);
