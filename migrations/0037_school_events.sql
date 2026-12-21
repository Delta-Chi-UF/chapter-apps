-- School events (Dec 20, Zack): a calendar category for football games and other UF events, drawn in orange and blue.
-- Its CSS color is --cat-10 (orange) with --cat-10-bg (orange and blue split) in web/src/styles.css.
INSERT OR IGNORE INTO categories (id, key, name, color_hex, default_visibility, sort) VALUES
  (10, 'school', 'School events', '#FA4616', 'everyone', 10);
-- A, B and C edit every category; the F gets all of them from his position (loadPerms).
INSERT OR IGNORE INTO role_categories (role_id, category_id)
  SELECT r.id, 10 FROM roles r WHERE r.key IN ('A', 'B', 'C');
