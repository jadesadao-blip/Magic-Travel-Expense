-- Columns that were applied via `drizzle push` but never captured in a
-- migration file.  Discovered by the schema-drift detection test.
-- Using IF NOT EXISTS guards so this is safe to run against a live DB
-- that already has the columns.

ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "is_auto_generated" boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "participant_user_id" integer REFERENCES "users"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "exchange_logs" ADD COLUMN IF NOT EXISTS "direction" varchar(3) NOT NULL DEFAULT 'OUT';
