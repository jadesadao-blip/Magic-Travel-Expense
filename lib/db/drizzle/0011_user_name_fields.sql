-- Separate first/last name and nickname for employees. The existing single
-- `full_name` column is kept (auto-composed from first + last) so nothing
-- downstream breaks. IF NOT EXISTS guards keep this safe to run against a live
-- DB that already has the columns.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "first_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nick_name" text;
