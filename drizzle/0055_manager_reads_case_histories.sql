-- Aflah (29 Nov 2026): case histories visible to Akhila, the manager. Same as ticking "Read every client's case history"
-- for Manager in Settings > Roles & access (untick there to undo).
INSERT INTO "role_permission" ("access_role", "permission", "allowed") VALUES ('manager', 'casenotes.read_all', true)
ON CONFLICT ("access_role", "permission") DO UPDATE SET "allowed" = excluded."allowed", "updated_at" = now();
