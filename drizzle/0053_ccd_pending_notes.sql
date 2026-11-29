-- Aflah (29 Nov 2026): coordinators clear sessions that didn't happen from Pending case notes, so CCD sees that page.
-- It lists sessions still without a note (never the notes themselves).
INSERT INTO "role_permission" ("access_role", "permission", "allowed") VALUES ('ccd', 'casenotes.pending', true)
ON CONFLICT ("access_role", "permission") DO UPDATE SET "allowed" = excluded."allowed", "updated_at" = now();
