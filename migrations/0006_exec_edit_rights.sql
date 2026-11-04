-- Turn on edit rights for C and for every exec position that has a category.
-- A, B and C edit everything and have full admin; every other exec edits only his own category
-- (G = Brotherhood, H = House, E = Alumni and family, Rush Chair = Recruitment, and so on).
-- D and F stay view-only on purpose (no category).
INSERT INTO audit_log (actor_id, action, entity_type, entity_id, summary, undoable, created_at)
SELECT NULL, 'role_rights', 'role', id, 'Setup turned on edit rights for ' || name, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM roles
WHERE is_exec = 1 AND enabled = 0 AND id IN (SELECT role_id FROM role_categories);

UPDATE roles SET enabled = 1
WHERE is_exec = 1 AND enabled = 0 AND id IN (SELECT role_id FROM role_categories);
