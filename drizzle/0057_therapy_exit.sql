-- Why a client stopped therapy with their psychologist (Reports > Therapist performance).
ALTER TABLE "client_therapist" ADD COLUMN "exit_reason" text;
--> statement-breakpoint
ALTER TABLE "client_therapist" ADD COLUMN "exit_note" text;
--> statement-breakpoint
ALTER TABLE "client_therapist" ADD CONSTRAINT "client_therapist_exit_reason" CHECK ("exit_reason" is null or "exit_reason" in ('terminated', 'not_responding', 'quit'));
