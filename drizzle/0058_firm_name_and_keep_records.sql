-- The live settings still had the placeholder name "My firm": the public booking page, messages and emails use it.
UPDATE "business" SET "name" = 'Mindlap' WHERE "name" = 'My firm';
--> statement-breakpoint
UPDATE "business" SET "logo_url" = 'https://book.mindlap.in/brand/mindlap-logo.png' WHERE "logo_url" IS NULL;
--> statement-breakpoint
UPDATE "business" SET "brand_color" = '#4A2E80' WHERE "brand_color" = '#000000';
--> statement-breakpoint
UPDATE "service" SET "name" = 'Couple therapy' WHERE "name" = 'couple therapy';
--> statement-breakpoint
-- Deleting a client no longer erases clinical or payment records: after the Bin only contact details are wiped.
ALTER TABLE "client" ADD COLUMN "anonymised_at" timestamp with time zone;
--> statement-breakpoint
-- Only admins delete clients (managers had it by default).
DELETE FROM "role_permission" WHERE "permission" = 'clients.delete' AND "access_role" <> 'admin';
