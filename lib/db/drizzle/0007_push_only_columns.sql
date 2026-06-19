-- Columns that were applied via `drizzle push` but never captured in a
-- migration file.  A fresh deployment was missing these, causing runtime
-- errors.  Using IF NOT EXISTS / column-exists guards so this is safe to
-- run against a live DB that already has the columns.

ALTER TABLE "budget_categories" ADD COLUMN IF NOT EXISTS "sub_item" text;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN IF NOT EXISTS "currency" text NOT NULL DEFAULT 'LAK';--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN IF NOT EXISTS "rate_snapshot" double precision NOT NULL DEFAULT 1;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "position" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_exchange_rates" jsonb;
