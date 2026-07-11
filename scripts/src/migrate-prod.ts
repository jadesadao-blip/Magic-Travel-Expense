/**
 * Idempotent production schema migration.
 * Safe to re-run — every statement uses IF NOT EXISTS or an exception guard.
 * Called by the build pipeline BEFORE seed-all so the schema is always current.
 *
 * Run standalone: pnpm --filter @workspace/scripts run migrate-prod
 */

import { pool } from "@workspace/db";

async function run(label: string, sql: string) {
  try {
    await pool.query(sql);
    console.log(`  ✓ ${label}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // "already exists" and "duplicate_object" errors are safe to ignore —
    // the object was created by a prior run.
    if (
      msg.includes("already exists") ||
      msg.includes("duplicate_object") ||
      msg.includes("duplicate column")
    ) {
      console.log(`  · ${label} (already applied)`);
    } else {
      console.error(`  ✗ ${label}: ${msg}`);
      throw err;
    }
  }
}

async function main() {
  console.log("\n════════════════════════════════════════");
  console.log("  Schema Migration — Magic Travel Expense Manager");
  console.log("════════════════════════════════════════\n");

  // ── migration 0004 — new tables (CREATE TABLE IF NOT EXISTS) ─────────────────

  await run("employee_levels table", `
    CREATE TABLE IF NOT EXISTS "employee_levels" (
      "id" serial PRIMARY KEY NOT NULL,
      "level_name" text NOT NULL,
      "level_number" integer DEFAULT 0 NOT NULL,
      "per_diem_rate" double precision DEFAULT 0 NOT NULL,
      "accommodation_rate" double precision DEFAULT 0 NOT NULL,
      "room_type" text DEFAULT 'SHARED_BY_GENDER' NOT NULL
    )
  `);

  await run("trip_status_history table", `
    CREATE TABLE IF NOT EXISTS "trip_status_history" (
      "id" serial PRIMARY KEY NOT NULL,
      "trip_id" integer NOT NULL,
      "from_status" text NOT NULL,
      "to_status" text NOT NULL,
      "changed_by_id" integer NOT NULL,
      "changed_by_name" text NOT NULL,
      "note" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);

  await run("advance_cash_sub_categories table", `
    CREATE TABLE IF NOT EXISTS "advance_cash_sub_categories" (
      "id" serial PRIMARY KEY NOT NULL,
      "name" text NOT NULL,
      "is_active" boolean DEFAULT true NOT NULL,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);

  await run("overseas_allowances table", `
    CREATE TABLE IF NOT EXISTS "overseas_allowances" (
      "id" serial PRIMARY KEY NOT NULL,
      "country" text NOT NULL,
      "country_code" text DEFAULT '' NOT NULL,
      "level" integer NOT NULL,
      "meal_rate" double precision DEFAULT 0 NOT NULL,
      "accommodation_rate" double precision DEFAULT 0 NOT NULL,
      "transport_rate" double precision DEFAULT 0 NOT NULL,
      "notes" text
    )
  `);

  await run("overseas_allowances.country_code column (if table pre-existed)", `
    ALTER TABLE "overseas_allowances" ADD COLUMN IF NOT EXISTS "country_code" text NOT NULL DEFAULT ''
  `);

  await run("overseas_allowances.accommodation_rate column", `
    ALTER TABLE "overseas_allowances" ADD COLUMN IF NOT EXISTS "accommodation_rate" double precision NOT NULL DEFAULT 0
  `);

  await run("overseas_allowances.transport_rate column", `
    ALTER TABLE "overseas_allowances" ADD COLUMN IF NOT EXISTS "transport_rate" double precision NOT NULL DEFAULT 0
  `);

  await run("overseas_allowances.notes column", `
    ALTER TABLE "overseas_allowances" ADD COLUMN IF NOT EXISTS "notes" text
  `);

  // Backfill country_code from the country name (rows seeded before country_code existed).
  // Rows added by seed-all used country names like "ໄທ (Thailand)" — we can extract the
  // ISO code from the parenthesised suffix, or map known names directly.
  await run("overseas_allowances — backfill country_code from country name", `
    UPDATE "overseas_allowances" SET "country_code" = CASE
      WHEN "country" ILIKE '%Cambodia%'              THEN 'KH'
      WHEN "country" ILIKE '%Thailand%'              THEN 'TH'
      WHEN "country" ILIKE '%Vietnam%'               THEN 'VN'
      WHEN "country" ILIKE '%Myanmar%'               THEN 'MM'
      WHEN "country" ILIKE '%China%' OR "country" ILIKE '%HK%' OR "country" ILIKE '%Hong%' THEN 'CN'
      WHEN "country" ILIKE '%Malaysia%' OR "country" ILIKE '%Indonesia%' THEN 'MY'
      WHEN "country" ILIKE '%Singapore%'             THEN 'SG'
      WHEN "country" ILIKE '%India%'                 THEN 'IN'
      WHEN "country" ILIKE '%Japan%'                 THEN 'JP'
      WHEN "country" ILIKE '%Korea%'                 THEN 'KR'
      WHEN "country" ILIKE '%America%' OR "country" ILIKE '%USA%' THEN 'US'
      WHEN "country" ILIKE '%Australia%' OR "country" ILIKE '%NZ%' THEN 'AU'
      WHEN "country" ILIKE '%Europe%'                THEN 'EU'
      ELSE "country_code"
    END
    WHERE "country_code" = ''
  `);

  // Remove any duplicate (country_code, level) rows that still remain after the backfill,
  // keeping only the row with the highest id (most recently inserted).
  await run("overseas_allowances — deduplicate (country_code, level)", `
    DELETE FROM "overseas_allowances" a
    USING "overseas_allowances" b
    WHERE a."country_code" = b."country_code"
      AND a."level" = b."level"
      AND a."id" < b."id"
  `);

  await run("overseas_allowances unique constraint", `
    DO $$ BEGIN
      ALTER TABLE "overseas_allowances"
        ADD CONSTRAINT "overseas_allowances_code_level" UNIQUE("country_code","level");
    EXCEPTION WHEN duplicate_object THEN null;
    END $$
  `);

  await run("exchange_logs table", `
    CREATE TABLE IF NOT EXISTS "exchange_logs" (
      "id" serial PRIMARY KEY NOT NULL,
      "trip_id" integer NOT NULL,
      "exchange_date" date NOT NULL,
      "from_currency" text NOT NULL,
      "from_amount" double precision NOT NULL,
      "to_currency" text NOT NULL,
      "to_amount" double precision NOT NULL,
      "exchange_rate" double precision NOT NULL,
      "receipt_url" text,
      "notes" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);

  await run("notifications table", `
    CREATE TABLE IF NOT EXISTS "notifications" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL,
      "trip_id" integer,
      "type" text NOT NULL,
      "title" text NOT NULL,
      "message" text NOT NULL,
      "is_read" boolean DEFAULT false NOT NULL,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);

  await run("trip_settlements table", `
    CREATE TABLE IF NOT EXISTS "trip_settlements" (
      "id" serial PRIMARY KEY NOT NULL,
      "trip_id" integer NOT NULL,
      "actual_total_lak" double precision NOT NULL,
      "advance_amount_lak" double precision NOT NULL,
      "settlement_amount" double precision NOT NULL,
      "settlement_formula" text,
      "payment_method" text DEFAULT 'OTHER' NOT NULL,
      "bank_reference" text,
      "payment_note" text,
      "settled_by_id" integer,
      "settled_at" timestamp with time zone,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT "trip_settlements_trip_id_unique" UNIQUE("trip_id")
    )
  `);

  await run("advance_cash_records table", `
    CREATE TABLE IF NOT EXISTS "advance_cash_records" (
      "id" serial PRIMARY KEY NOT NULL,
      "trip_id" integer NOT NULL,
      "amount" double precision NOT NULL,
      "currency" text NOT NULL,
      "exchange_rate" double precision DEFAULT 1 NOT NULL,
      "amount_lak" double precision NOT NULL,
      "given_by_id" integer,
      "given_at" timestamp with time zone DEFAULT now() NOT NULL,
      "note" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);

  await run("ai_jobs table", `
    CREATE TABLE IF NOT EXISTS "ai_jobs" (
      "id" serial PRIMARY KEY NOT NULL,
      "type" text NOT NULL,
      "trip_id" integer,
      "requested_by" integer NOT NULL,
      "status" text DEFAULT 'PENDING' NOT NULL,
      "input_url" text,
      "result" text,
      "error_msg" text,
      "started_at" timestamp with time zone,
      "completed_at" timestamp with time zone,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);

  await run("per_diem_records table", `
    CREATE TABLE IF NOT EXISTS "per_diem_records" (
      "id" serial PRIMARY KEY NOT NULL,
      "trip_id" integer NOT NULL,
      "user_id" integer,
      "user_name" text NOT NULL,
      "expense_date" date NOT NULL,
      "rate_used" double precision DEFAULT 0 NOT NULL,
      "rate_source" text DEFAULT 'EMPLOYEE_LEVEL' NOT NULL,
      "amount_lak" double precision DEFAULT 0 NOT NULL,
      "is_half_day" boolean DEFAULT false NOT NULL,
      "accommodation_rate_hint" double precision DEFAULT 0 NOT NULL,
      "transport_rate_hint" double precision DEFAULT 0 NOT NULL,
      "multiplier" numeric(4, 2) DEFAULT '1.00' NOT NULL,
      "rule_applied" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT "per_diem_records_trip_user_date" UNIQUE("trip_id","user_id","expense_date")
    )
  `);

  await run("exchange_rate_cache table", `
    CREATE TABLE IF NOT EXISTS "exchange_rate_cache" (
      "id" serial PRIMARY KEY NOT NULL,
      "from_currency" text NOT NULL,
      "to_currency" text NOT NULL,
      "rate" double precision NOT NULL,
      "fetched_at" timestamp with time zone NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);

  await run("trip_code_sequences table", `
    CREATE TABLE IF NOT EXISTS "trip_code_sequences" (
      "country_code" varchar(5) NOT NULL,
      "year_code" varchar(2) NOT NULL,
      "last_seq" integer DEFAULT 0 NOT NULL,
      CONSTRAINT "trip_code_sequences_country_code_year_code_pk" PRIMARY KEY("country_code","year_code")
    )
  `);

  await run("company_settings table", `
    CREATE TABLE IF NOT EXISTS "company_settings" (
      "id" serial PRIMARY KEY NOT NULL,
      "setting_key" text NOT NULL,
      "setting_value" text NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT "company_settings_setting_key_unique" UNIQUE("setting_key")
    )
  `);

  await run("trip_collaborators table", `
    CREATE TABLE IF NOT EXISTS "trip_collaborators" (
      "trip_id" integer NOT NULL,
      "user_id" integer NOT NULL,
      "role" varchar(10) DEFAULT 'EDITOR' NOT NULL,
      "invited_by" integer,
      "joined_at" timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT "trip_collaborators_trip_id_user_id_pk" PRIMARY KEY("trip_id","user_id"),
      CONSTRAINT "trip_collaborators_role_check" CHECK ("trip_collaborators"."role" IN ('OWNER', 'EDITOR', 'VIEWER'))
    )
  `);

  // ── migration 0004 — ALTER TABLE columns ────────────────────────────────────

  await run("users.status column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'ACTIVE' NOT NULL`);
  await run("users.gender column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gender" text DEFAULT 'UNSPECIFIED'`);
  await run("users.employee_level_id column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "employee_level_id" integer`);
  await run("users.manager_id column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "manager_id" integer`);

  // ── later user-column migrations (0001 / 0007 / 0009) ────────────────────────
  // These were added after the 0004 batch above. migrate-prod must ensure them too,
  // or seed-all (which selects the full users schema) fails on a missing column.
  await run("users.employee_code column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "employee_code" text`);
  await run("users.first_name column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "first_name" text`);
  await run("users.last_name column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_name" text`);
  await run("users.nick_name column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nick_name" text`);
  await run("users.phone column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" text`);
  await run("users.avatar_url column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" text`);
  await run("users.language_preference column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "language_preference" text DEFAULT 'lo'`);
  await run("users.position column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "position" text`);
  await run("users.default_exchange_rates column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_exchange_rates" jsonb`);
  await run("users.needs_profile_update column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "needs_profile_update" boolean DEFAULT false NOT NULL`);

  await run("trips.participants column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "participants" jsonb`);
  await run("trips.approver_id column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "approver_id" integer`);
  await run("trips.advance_amount column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "advance_amount" double precision DEFAULT 0 NOT NULL`);
  await run("trips.no_bill_limit_lak column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "no_bill_limit_lak" double precision`);
  await run("trips.per_diem_enabled column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "per_diem_enabled" boolean DEFAULT true NOT NULL`);
  await run("trips.project_code column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "project_code" varchar(20)`);
  await run("trips.deleted_at column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone`);
  await run("trips.deleted_by_id column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "deleted_by_id" integer`);

  // ── external-mode trip field: total cash brought ────────────────────────────
  await run("trips.total_cash column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "total_cash" double precision`);
  // migration 0017 — per-currency cash-brought breakdown (external plans)
  await run("trips.cash_amounts column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "cash_amounts" jsonb`);
  // migration 0018 — credit-card funding source (external plans)
  await run("trips.credit_card_amounts column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "credit_card_amounts" jsonb`);
  await run("trips.total_credit column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "total_credit" double precision`);
  await run("daily_expenses.payment_method column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "payment_method" text`);

  // ── migration 0019 — external_exchanges table (cash exchanges on external plans) ──
  await run("external_exchanges table", `
    CREATE TABLE IF NOT EXISTS "external_exchanges" (
      "id" serial PRIMARY KEY NOT NULL,
      "trip_id" integer NOT NULL,
      "from_currency" text NOT NULL,
      "amount_given" double precision NOT NULL,
      "to_currency" text NOT NULL,
      "amount_received" double precision NOT NULL,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);
  await run("external_exchanges fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "external_exchanges" ADD CONSTRAINT "external_exchanges_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("idx external_exchanges.trip_id", `CREATE INDEX IF NOT EXISTS "external_exchanges_trip_id_idx" ON "external_exchanges" USING btree ("trip_id")`);

  // ── migration 0012 — trip reminder dedupe columns ───────────────────────────
  await run("trips.start_reminder_sent_at column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "start_reminder_sent_at" timestamp with time zone`);
  await run("trips.end_reminder_sent_at column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "end_reminder_sent_at" timestamp with time zone`);

  await run("master_categories.suggestions_mode column", `ALTER TABLE "master_categories" ADD COLUMN IF NOT EXISTS "suggestions_mode" text DEFAULT 'text' NOT NULL`);
  await run("master_categories.sub_item_suggestions column", `ALTER TABLE "master_categories" ADD COLUMN IF NOT EXISTS "sub_item_suggestions" jsonb DEFAULT '[]'::jsonb NOT NULL`);

  await run("daily_expenses.advance_cash_sub_category_id column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "advance_cash_sub_category_id" integer`);
  await run("daily_expenses.room_type column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "room_type" text`);
  await run("daily_expenses.room_occupants column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "room_occupants" jsonb`);
  await run("daily_expenses.split_method column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "split_method" text DEFAULT 'PROPORTIONAL'`);
  await run("daily_expenses.split_details column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "split_details" jsonb`);
  await run("daily_expenses.recorded_by column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "recorded_by" text`);
  await run("daily_expenses.recorded_by_user_id column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "recorded_by_user_id" integer`);
  await run("daily_expenses.deleted_at column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone`);
  await run("daily_expenses.deleted_by_id column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "deleted_by_id" integer`);

  // ── external-mode expense fields: day + time-of-day slot ─────────────────────
  await run("daily_expenses.day_number column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "day_number" integer`);
  await run("daily_expenses.time_slot column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "time_slot" text`);

  // ── migration 0006 — trip_settlements multicurrency columns ─────────────────
  // The startup baseline (baselineIfProvisioned in runMigrations.ts) uses
  // trip_settlements.net_expense_usd as its "schema is at head" sentinel. The
  // CREATE TABLE above predates migration 0006, so without these ALTERs prod's
  // settlements table lacks net_expense_usd, the baseline is skipped, and the
  // boot-time migrator replays non-idempotent early migrations → the container
  // exits before listening → the deploy fails its startup health probe. Adding
  // them here (idempotent) keeps the sentinel present so baseline works.
  await run("trip_settlements.advance_usd column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "advance_usd" numeric(15, 2)`);
  await run("trip_settlements.exchanged_usd column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "exchanged_usd" numeric(15, 2)`);
  await run("trip_settlements.remaining_usd column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "remaining_usd" numeric(15, 2)`);
  await run("trip_settlements.advance_fcy column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "advance_fcy" numeric(15, 2)`);
  await run("trip_settlements.spent_fcy column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "spent_fcy" numeric(15, 2)`);
  await run("trip_settlements.remaining_fcy column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "remaining_fcy" numeric(15, 2)`);
  await run("trip_settlements.returned_fcy_as_usd column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "returned_fcy_as_usd" numeric(15, 2)`);
  await run("trip_settlements.returned_usd column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "returned_usd" numeric(15, 2)`);
  await run("trip_settlements.returned_fcy column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "returned_fcy" numeric(15, 2)`);
  await run("trip_settlements.fcy_code column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "fcy_code" varchar(5)`);
  await run("trip_settlements.closing_rate column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "closing_rate" numeric(15, 4)`);
  await run("trip_settlements.net_expense_usd column", `ALTER TABLE "trip_settlements" ADD COLUMN IF NOT EXISTS "net_expense_usd" numeric(15, 2)`);

  // ── migration 0004 — foreign keys & indexes (all wrapped in exception guards) ─

  await run("trip_status_history fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "trip_status_history" ADD CONSTRAINT "trip_status_history_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trip_status_history fk changed_by_id", `
    DO $$ BEGIN
      ALTER TABLE "trip_status_history" ADD CONSTRAINT "trip_status_history_changed_by_id_users_id_fk"
        FOREIGN KEY ("changed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("exchange_logs fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "exchange_logs" ADD CONSTRAINT "exchange_logs_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("notifications fk user_id", `
    DO $$ BEGIN
      ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk"
        FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("notifications fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "notifications" ADD CONSTRAINT "notifications_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trip_settlements fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "trip_settlements" ADD CONSTRAINT "trip_settlements_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trip_settlements fk settled_by_id", `
    DO $$ BEGIN
      ALTER TABLE "trip_settlements" ADD CONSTRAINT "trip_settlements_settled_by_id_users_id_fk"
        FOREIGN KEY ("settled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("advance_cash_records fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "advance_cash_records" ADD CONSTRAINT "advance_cash_records_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("advance_cash_records fk given_by_id", `
    DO $$ BEGIN
      ALTER TABLE "advance_cash_records" ADD CONSTRAINT "advance_cash_records_given_by_id_users_id_fk"
        FOREIGN KEY ("given_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("ai_jobs fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("ai_jobs fk requested_by", `
    DO $$ BEGIN
      ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_requested_by_users_id_fk"
        FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("per_diem_records fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "per_diem_records" ADD CONSTRAINT "per_diem_records_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("per_diem_records fk user_id", `
    DO $$ BEGIN
      ALTER TABLE "per_diem_records" ADD CONSTRAINT "per_diem_records_user_id_users_id_fk"
        FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trip_collaborators fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "trip_collaborators" ADD CONSTRAINT "trip_collaborators_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trip_collaborators fk user_id", `
    DO $$ BEGIN
      ALTER TABLE "trip_collaborators" ADD CONSTRAINT "trip_collaborators_user_id_users_id_fk"
        FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trip_collaborators fk invited_by", `
    DO $$ BEGIN
      ALTER TABLE "trip_collaborators" ADD CONSTRAINT "trip_collaborators_invited_by_users_id_fk"
        FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("users fk employee_level_id", `
    DO $$ BEGIN
      ALTER TABLE "users" ADD CONSTRAINT "users_employee_level_id_employee_levels_id_fk"
        FOREIGN KEY ("employee_level_id") REFERENCES "public"."employee_levels"("id") ON DELETE no action ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("users fk manager_id", `
    DO $$ BEGIN
      ALTER TABLE "users" ADD CONSTRAINT "users_manager_id_users_id_fk"
        FOREIGN KEY ("manager_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trips fk approver_id", `
    DO $$ BEGIN
      ALTER TABLE "trips" ADD CONSTRAINT "trips_approver_id_users_id_fk"
        FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("trips fk deleted_by_id", `
    DO $$ BEGIN
      ALTER TABLE "trips" ADD CONSTRAINT "trips_deleted_by_id_users_id_fk"
        FOREIGN KEY ("deleted_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("daily_expenses fk advance_cash_sub_category_id", `
    DO $$ BEGIN
      ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_advance_cash_sub_category_id_advance_cash_sub_categories_id_fk"
        FOREIGN KEY ("advance_cash_sub_category_id") REFERENCES "public"."advance_cash_sub_categories"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("daily_expenses fk recorded_by_user_id", `
    DO $$ BEGIN
      ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_recorded_by_user_id_users_id_fk"
        FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("daily_expenses fk deleted_by_id", `
    DO $$ BEGIN
      ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_deleted_by_id_users_id_fk"
        FOREIGN KEY ("deleted_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);

  // ── migration 0004 — indexes ─────────────────────────────────────────────────

  await run("idx trip_status_history.trip_id", `CREATE INDEX IF NOT EXISTS "trip_status_history_trip_id_idx" ON "trip_status_history" USING btree ("trip_id")`);
  await run("idx exchange_logs.trip_id", `CREATE INDEX IF NOT EXISTS "exchange_logs_trip_id_idx" ON "exchange_logs" USING btree ("trip_id")`);
  await run("idx exchange_logs.exchange_date", `CREATE INDEX IF NOT EXISTS "exchange_logs_date_idx" ON "exchange_logs" USING btree ("exchange_date")`);
  await run("idx notifications.user_id", `CREATE INDEX IF NOT EXISTS "notifications_user_id_idx" ON "notifications" USING btree ("user_id")`);
  await run("idx notifications.user_id+is_read", `CREATE INDEX IF NOT EXISTS "notifications_user_id_is_read_idx" ON "notifications" USING btree ("user_id","is_read")`);
  await run("idx trip_settlements.trip_id", `CREATE INDEX IF NOT EXISTS "trip_settlements_trip_id_idx" ON "trip_settlements" USING btree ("trip_id")`);
  await run("idx advance_cash_records.trip_id", `CREATE INDEX IF NOT EXISTS "advance_cash_records_trip_id_idx" ON "advance_cash_records" USING btree ("trip_id")`);
  await run("idx ai_jobs.requested_by", `CREATE INDEX IF NOT EXISTS "ai_jobs_requested_by_idx" ON "ai_jobs" USING btree ("requested_by")`);
  await run("idx ai_jobs.status", `CREATE INDEX IF NOT EXISTS "ai_jobs_status_idx" ON "ai_jobs" USING btree ("status")`);
  await run("idx per_diem_records.trip_id", `CREATE INDEX IF NOT EXISTS "per_diem_records_trip_id_idx" ON "per_diem_records" USING btree ("trip_id")`);
  await run("unique idx exchange_rate_cache pair", `CREATE UNIQUE INDEX IF NOT EXISTS "exchange_rate_cache_pair_idx" ON "exchange_rate_cache" USING btree ("from_currency","to_currency")`);
  await run("idx trips.owner_id+status", `CREATE INDEX IF NOT EXISTS "trips_owner_id_status_idx" ON "trips" USING btree ("owner_id","status")`);
  await run("idx trips.start_date", `CREATE INDEX IF NOT EXISTS "trips_start_date_idx" ON "trips" USING btree ("start_date")`);
  await run("unique trips.project_code", `
    DO $$ BEGIN
      ALTER TABLE "trips" ADD CONSTRAINT "trips_project_code_unique" UNIQUE("project_code");
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);

  // ── migration 0005 — export_logs table ──────────────────────────────────────

  await run("export_logs table", `
    CREATE TABLE IF NOT EXISTS "export_logs" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL,
      "exported_at" timestamp with time zone DEFAULT now() NOT NULL,
      "filters" jsonb NOT NULL,
      "trip_count" integer DEFAULT 0 NOT NULL,
      "expense_count" integer DEFAULT 0 NOT NULL
    )
  `);
  await run("export_logs fk user_id", `
    DO $$ BEGIN
      ALTER TABLE "export_logs" ADD CONSTRAINT "export_logs_user_id_users_id_fk"
        FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("idx export_logs.user_id", `CREATE INDEX IF NOT EXISTS "export_logs_user_id_idx" ON "export_logs" USING btree ("user_id")`);
  await run("idx export_logs.exported_at", `CREATE INDEX IF NOT EXISTS "export_logs_exported_at_idx" ON "export_logs" USING btree ("exported_at")`);

  // ── migration 0009 — users.needs_profile_update ─────────────────────────────

  await run("users.needs_profile_update column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "needs_profile_update" boolean NOT NULL DEFAULT false`);

  // ── migration 0010 — export_logs.format ─────────────────────────────────────

  await run("export_logs format column", `ALTER TABLE "export_logs" ADD COLUMN IF NOT EXISTS "format" text DEFAULT 'EXCEL' NOT NULL`);

  // ── migration 0011 — users.first_name / last_name / nick_name ───────────────

  await run("users.first_name column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "first_name" text`);
  await run("users.last_name column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_name" text`);
  await run("users.nick_name column", `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nick_name" text`);

  // ── migration 0012 — trips.start_reminder_sent_at / end_reminder_sent_at ────

  await run("trips.start_reminder_sent_at column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "start_reminder_sent_at" timestamp with time zone`);
  await run("trips.end_reminder_sent_at column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "end_reminder_sent_at" timestamp with time zone`);

  // ── migration 0013 — activities table + daily_expenses.activity_id ───────────

  await run("activities table", `
    CREATE TABLE IF NOT EXISTS "activities" (
      "id" serial PRIMARY KEY NOT NULL,
      "trip_id" integer NOT NULL,
      "name" text NOT NULL,
      "planned_amount" double precision,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL
    )
  `);
  await run("activities fk trip_id", `
    DO $$ BEGIN
      ALTER TABLE "activities" ADD CONSTRAINT "activities_trip_id_trips_id_fk"
        FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);
  await run("idx activities.trip_id", `CREATE INDEX IF NOT EXISTS "activities_trip_id_idx" ON "activities" USING btree ("trip_id")`);
  await run("daily_expenses.activity_id column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "activity_id" integer`);
  await run("daily_expenses fk activity_id", `
    DO $$ BEGIN
      ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_activity_id_activities_id_fk"
        FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);

  // ── activities.day_number (added after 0013 via direct ALTER on dev) ────────
  // The 0013 CREATE TABLE did not include day_number; it was backfilled on dev
  // directly. Without this, all activities routes throw a 500 in production.

  await run("activities.day_number column", `ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "day_number" integer`);

  // ── migration 0014 — budget_categories.participant_user_id ──────────────────
  // Stable per-participant FK for per-person budget rows (flight/visa/transport).
  // Nullable: shared rows and legacy rows keep it null and fall back to name matching.

  await run("budget_categories.participant_user_id column", `ALTER TABLE "budget_categories" ADD COLUMN IF NOT EXISTS "participant_user_id" integer`);
  await run("budget_categories fk participant_user_id", `
    DO $$ BEGIN
      ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_participant_user_id_users_id_fk"
        FOREIGN KEY ("participant_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);

  // ── daily_expenses.participant_user_id (schema parity) ──────────────────────

  await run("daily_expenses.participant_user_id column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "participant_user_id" integer`);
  await run("daily_expenses fk participant_user_id", `
    DO $$ BEGIN
      ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_participant_user_id_users_id_fk"
        FOREIGN KEY ("participant_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN null; END $$
  `);

  // ── migration 0000_add_budget_amount — daily_expenses.budget_amount ─────────
  // Added very early via push-only migration; missed from the hand-maintained script.

  await run("daily_expenses.budget_amount column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "budget_amount" double precision`);

  // ── migration 0008_push_only_columns_2 — is_auto_generated + direction ───────
  // These push-only columns were applied to the dev DB directly and never added
  // to this hand-maintained script, causing a production 500 on first use.

  await run("daily_expenses.is_auto_generated column", `ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "is_auto_generated" boolean NOT NULL DEFAULT false`);
  await run("exchange_logs.direction column", `ALTER TABLE "exchange_logs" ADD COLUMN IF NOT EXISTS "direction" varchar(3) NOT NULL DEFAULT 'OUT'`);

  // ── migration 0002 — trips.plan_edited + trips.rejection_note ───────────────

  await run("trips.plan_edited column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "plan_edited" boolean NOT NULL DEFAULT false`);
  await run("trips.rejection_note column", `ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "rejection_note" text`);

  console.log("\n✅ Migration complete\n");
  await pool.end();
}

main().catch((err) => {
  console.error("\n❌ Migration failed:", err);
  process.exit(1);
});
