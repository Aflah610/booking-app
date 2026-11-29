-- Pending case notes: a session whose note will never come (the psychologist has left, or the client didn't pay).
ALTER TABLE "booking" ADD COLUMN "note_waived" text;
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_note_waived" CHECK ("note_waived" is null or "note_waived" in ('psychologist_left', 'not_paid'));
