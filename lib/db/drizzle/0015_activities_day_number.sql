-- Add day_number to activities table. This column was added to the schema
-- directly via ALTER TABLE on the dev DB (push-only); this migration file
-- brings the Drizzle migration chain into parity so fresh installs and the
-- schema-drift test both produce the correct table shape.

ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "day_number" integer;
