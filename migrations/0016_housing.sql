-- Housing app: who is on the housing team.
-- The H (chapter role 'H') and the A (chapter role 'A') get full access automatically from their positions,
-- so they are never stored here. The H (or the A) appoints everyone in this table from the Housing app.
-- No row = a regular brother.
CREATE TABLE housing_roles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('internal_h', 'external_h', 'committee')),
  assigned_by INTEGER REFERENCES users(id),
  assigned_at TEXT NOT NULL
);
CREATE INDEX housing_roles_role ON housing_roles(role);
