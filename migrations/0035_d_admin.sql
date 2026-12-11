-- The D (Treasurer) is an admin, like A, B and C. Already applied by hand on production on 2026-12-11.
-- The D has no Calendar categories, so turning its switch on adds no Calendar rights.
UPDATE roles SET is_admin = 1, enabled = 1 WHERE key = 'D';
