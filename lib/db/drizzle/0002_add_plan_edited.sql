ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "plan_edited" boolean DEFAULT false NOT NULL;
