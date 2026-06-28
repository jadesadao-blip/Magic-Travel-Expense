-- External-user (activities-based) mode. External accounts plan trips around a
-- list of free-text activities with an optional planned amount, and record
-- expenses that reference an activity instead of an employee budget category.
-- All statements are idempotent (IF NOT EXISTS / duplicate_object guards) so
-- this is safe to run against a live DB that may already have the schema.

CREATE TABLE IF NOT EXISTS "activities" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"name" text NOT NULL,
	"planned_amount" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "activities" ADD CONSTRAINT "activities_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activities_trip_id_idx" ON "activities" USING btree ("trip_id");
--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "activity_id" integer;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
