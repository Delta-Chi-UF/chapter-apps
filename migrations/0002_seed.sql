INSERT INTO categories (id, key, name, color_hex, default_visibility, sort) VALUES
  (1, 'social',       'Social',            '#E8B820', 'everyone', 1),
  (2, 'brotherhood',  'Brotherhood',       '#2E9E5B', 'everyone', 2),
  (3, 'chapter',      'Chapter',           '#C8102E', 'everyone', 3),
  (4, 'recruitment',  'Recruitment',       '#4FB3F0', 'everyone', 4),
  (5, 'am',           'Associate members', '#1F3A93', 'everyone', 5),
  (6, 'philanthropy', 'Philanthropy',      '#8E44C9', 'everyone', 6),
  (7, 'alumni',       'Alumni and family', '#E0559A', 'everyone', 7),
  (8, 'house',        'House',             '#F07A1A', 'everyone', 8),
  (9, 'exec',         'Exec and admin',    '#8A8F98', 'exec',     9);

-- enabled = edit rights switched on. Test phase: A, B and both social chairs.
INSERT INTO roles (id, key, name, is_admin, can_poll, enabled, sort) VALUES
  (1,  'A',    'A',                        1, 1, 1, 1),
  (2,  'B',    'B',                        1, 1, 1, 2),
  (3,  'C',    'C',                        1, 1, 0, 3),
  (4,  'D',    'D',                        0, 0, 0, 4),
  (5,  'E',    'E',                        0, 1, 0, 5),
  (6,  'F',    'F',                        0, 0, 0, 6),
  (7,  'G',    'G',                        0, 1, 0, 7),
  (8,  'H',    'H',                        0, 1, 0, 8),
  (9,  'ISC',  'Internal Social Chair',    0, 1, 1, 9),
  (10, 'ESC',  'External Social Chair',    0, 1, 1, 10),
  (11, 'RUSH', 'Rush Chair',               0, 1, 0, 11),
  (12, 'AMC',  'AMC',                      0, 1, 0, 12),
  (13, 'PHIL', 'Director of Philanthropy', 0, 1, 0, 13);

INSERT INTO role_categories (role_id, category_id)
  SELECT r.id, c.id FROM roles r, categories c WHERE r.key IN ('A','B','C');
INSERT INTO role_categories (role_id, category_id) VALUES
  (9, 1), (10, 1),   -- social chairs -> Social
  (7, 2),            -- G -> Brotherhood
  (11, 4),           -- Rush -> Recruitment
  (12, 5),           -- AMC -> Associate members
  (5, 7),            -- E -> Alumni and family
  (8, 8),            -- H -> House
  (13, 6);           -- Philanthropy

INSERT INTO groups (id, name, created_at) VALUES (1, 'Social Committee', strftime('%Y-%m-%dT%H:%M:%fZ','now'));

INSERT INTO settings (key, value) VALUES ('exec_can_start_availability', '0');
