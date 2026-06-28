-- Trip lifecycle reminder dedupe columns. Each timestamp records when a
-- start/end reminder was last sent for the trip so the daily job never
-- re-sends. IF NOT EXISTS guards keep this safe against a live DB that may
-- already have the columns.

ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "start_reminder_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "end_reminder_sent_at" timestamp with time zone;
