-- Hot, warm or cold on a lead. (The other columns drizzle-kit listed here were already added by 0053 to 0058.)
ALTER TABLE "lead" ADD COLUMN "temperature" text;--> statement-breakpoint
ALTER TABLE "lead" ADD CONSTRAINT "lead_temperature" CHECK ("lead"."temperature" in ('hot', 'warm', 'cold'));--> statement-breakpoint
-- Aflah (30 Dec 2026): Ameen Dev comes off the therapist availability list. Same as unticking "Current staff" on his profile (tick it to undo).
UPDATE "staff" SET "active" = false WHERE "email" = 'ameendev@mindlap.in';
