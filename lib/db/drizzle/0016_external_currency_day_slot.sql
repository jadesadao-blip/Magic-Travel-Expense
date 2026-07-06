-- Task #26 external-user enhancements. These columns were added to the schema
-- directly via ALTER TABLE on the dev DB (push-only) and are covered by the
-- hand-maintained prod migrate script; this migration file brings the Drizzle
-- migration chain into parity so fresh installs and the schema-drift test both
-- produce the correct table shape.

-- Currency: total cash the traveller brought (stored in LAK).
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "total_cash" double precision;

-- Day + time-slot expense recording.
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "day_number" integer;
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "time_slot" text;
