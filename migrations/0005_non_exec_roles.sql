-- Roles can grant edit rights without making someone exec (no exec-only events, no phone numbers,
-- not in the "Exec" notification audience, not offered on the exec sign-up link).
ALTER TABLE roles ADD COLUMN is_exec INTEGER NOT NULL DEFAULT 1;
INSERT INTO roles (id, key, name, is_admin, can_poll, enabled, sort, is_exec) VALUES (14, 'SOCIAL_EDITOR', 'Social Editor', 0, 0, 1, 14, 0);
INSERT INTO role_categories (role_id, category_id) VALUES (14, 1);
