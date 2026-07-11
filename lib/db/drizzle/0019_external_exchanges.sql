-- Task: cash exchanges on external plans (e.g. 200 USD -> 270 SGD).
-- external_exchanges records "gave X of currency A, received Y of currency B";
-- the rate is derived (amount_given / amount_received), never stored or typed.
-- Isolated from the employee exchange_logs table.
CREATE TABLE IF NOT EXISTS "external_exchanges" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"from_currency" text NOT NULL,
	"amount_given" double precision NOT NULL,
	"to_currency" text NOT NULL,
	"amount_received" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "external_exchanges" ADD CONSTRAINT "external_exchanges_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "external_exchanges_trip_id_idx" ON "external_exchanges" USING btree ("trip_id");
