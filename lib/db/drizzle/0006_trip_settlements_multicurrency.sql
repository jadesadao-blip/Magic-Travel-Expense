DO $$ BEGIN
  ALTER TABLE "trip_settlements" ADD CONSTRAINT "trip_settlements_trip_id_unique" UNIQUE ("trip_id");
EXCEPTION
  WHEN duplicate_table THEN null;
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "advance_usd" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "exchanged_usd" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "remaining_usd" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "advance_fcy" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "spent_fcy" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "remaining_fcy" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "returned_fcy_as_usd" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "returned_usd" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "returned_fcy" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "fcy_code" varchar(5);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "closing_rate" numeric(15, 4);--> statement-breakpoint
ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "net_expense_usd" numeric(15, 2);
