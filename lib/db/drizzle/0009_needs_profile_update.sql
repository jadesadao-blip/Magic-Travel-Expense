-- Flag set when a user is auto-provisioned without a real name (fell back to
-- their email address). The frontend shows a one-time prompt asking the user
-- to enter their real first/last name, then clears the flag.
-- IF NOT EXISTS guard so this is safe to run against a live DB.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "needs_profile_update" boolean NOT NULL DEFAULT false;
