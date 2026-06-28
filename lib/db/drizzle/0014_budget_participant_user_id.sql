-- Stable per-participant owner for per-person budget rows. Read-time per-diem
-- attribution matches an auto per-diem expense to its budget row by this id so a
-- traveller rename never breaks the match (the name snapshot in sub_item can
-- drift; the id cannot). Nullable: shared rows (accommodation, section headers)
-- and legacy rows keep it null and fall back to name matching. IF NOT EXISTS /
-- duplicate_object guards keep this safe against a live DB that already has it.

ALTER TABLE "budget_categories" ADD COLUMN IF NOT EXISTS "participant_user_id" integer;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_participant_user_id_users_id_fk" FOREIGN KEY ("participant_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
