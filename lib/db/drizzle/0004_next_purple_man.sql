CREATE TABLE IF NOT EXISTS "employee_levels" (
        "id" serial PRIMARY KEY NOT NULL,
        "level_name" text NOT NULL,
        "level_number" integer DEFAULT 0 NOT NULL,
        "per_diem_rate" double precision DEFAULT 0 NOT NULL,
        "accommodation_rate" double precision DEFAULT 0 NOT NULL,
        "room_type" text DEFAULT 'SHARED_BY_GENDER' NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trip_status_history" (
        "id" serial PRIMARY KEY NOT NULL,
        "trip_id" integer NOT NULL,
        "from_status" text NOT NULL,
        "to_status" text NOT NULL,
        "changed_by_id" integer NOT NULL,
        "changed_by_name" text NOT NULL,
        "note" text,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "advance_cash_sub_categories" (
        "id" serial PRIMARY KEY NOT NULL,
        "name" text NOT NULL,
        "is_active" boolean DEFAULT true NOT NULL,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "overseas_allowances" (
        "id" serial PRIMARY KEY NOT NULL,
        "country" text NOT NULL,
        "country_code" text DEFAULT '' NOT NULL,
        "level" integer NOT NULL,
        "meal_rate" double precision DEFAULT 0 NOT NULL,
        "accommodation_rate" double precision DEFAULT 0 NOT NULL,
        "transport_rate" double precision DEFAULT 0 NOT NULL,
        "notes" text,
        CONSTRAINT "overseas_allowances_code_level" UNIQUE("country_code","level")
);
--> statement-breakpoint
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
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notifications" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL,
        "trip_id" integer,
        "type" text NOT NULL,
        "title" text NOT NULL,
        "message" text NOT NULL,
        "is_read" boolean DEFAULT false NOT NULL,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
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
);
--> statement-breakpoint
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
);
--> statement-breakpoint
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
);
--> statement-breakpoint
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
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "exchange_rate_cache" (
        "id" serial PRIMARY KEY NOT NULL,
        "from_currency" text NOT NULL,
        "to_currency" text NOT NULL,
        "rate" double precision NOT NULL,
        "fetched_at" timestamp with time zone NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trip_code_sequences" (
        "country_code" varchar(5) NOT NULL,
        "year_code" varchar(2) NOT NULL,
        "last_seq" integer DEFAULT 0 NOT NULL,
        CONSTRAINT "trip_code_sequences_country_code_year_code_pk" PRIMARY KEY("country_code","year_code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "company_settings" (
        "id" serial PRIMARY KEY NOT NULL,
        "setting_key" text NOT NULL,
        "setting_value" text NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
        CONSTRAINT "company_settings_setting_key_unique" UNIQUE("setting_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trip_collaborators" (
        "trip_id" integer NOT NULL,
        "user_id" integer NOT NULL,
        "role" varchar(10) DEFAULT 'EDITOR' NOT NULL,
        "invited_by" integer,
        "joined_at" timestamp with time zone DEFAULT now() NOT NULL,
        CONSTRAINT "trip_collaborators_trip_id_user_id_pk" PRIMARY KEY("trip_id","user_id"),
        CONSTRAINT "trip_collaborators_role_check" CHECK ("trip_collaborators"."role" IN ('OWNER', 'EDITOR', 'VIEWER'))
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'ACTIVE' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gender" text DEFAULT 'UNSPECIFIED';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "employee_level_id" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "manager_id" integer;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "participants" jsonb;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "approver_id" integer;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "advance_amount" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "no_bill_limit_lak" double precision;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "per_diem_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "project_code" varchar(20);--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "deleted_by_id" integer;--> statement-breakpoint
ALTER TABLE "master_categories" ADD COLUMN IF NOT EXISTS "suggestions_mode" text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "master_categories" ADD COLUMN IF NOT EXISTS "sub_item_suggestions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "advance_cash_sub_category_id" integer;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "room_type" text;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "room_occupants" jsonb;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "split_method" text DEFAULT 'PROPORTIONAL';--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "split_details" jsonb;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "recorded_by" text;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "recorded_by_user_id" integer;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "deleted_by_id" integer;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_status_history" ADD CONSTRAINT "trip_status_history_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_status_history" ADD CONSTRAINT "trip_status_history_changed_by_id_users_id_fk" FOREIGN KEY ("changed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "exchange_logs" ADD CONSTRAINT "exchange_logs_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "notifications" ADD CONSTRAINT "notifications_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_settlements" ADD CONSTRAINT "trip_settlements_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_settlements" ADD CONSTRAINT "trip_settlements_settled_by_id_users_id_fk" FOREIGN KEY ("settled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "advance_cash_records" ADD CONSTRAINT "advance_cash_records_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "advance_cash_records" ADD CONSTRAINT "advance_cash_records_given_by_id_users_id_fk" FOREIGN KEY ("given_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "per_diem_records" ADD CONSTRAINT "per_diem_records_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "per_diem_records" ADD CONSTRAINT "per_diem_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_collaborators" ADD CONSTRAINT "trip_collaborators_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_collaborators" ADD CONSTRAINT "trip_collaborators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_collaborators" ADD CONSTRAINT "trip_collaborators_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trip_status_history_trip_id_idx" ON "trip_status_history" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exchange_logs_trip_id_idx" ON "exchange_logs" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exchange_logs_date_idx" ON "exchange_logs" USING btree ("exchange_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_id_idx" ON "notifications" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_id_is_read_idx" ON "notifications" USING btree ("user_id","is_read");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trip_settlements_trip_id_idx" ON "trip_settlements" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "advance_cash_records_trip_id_idx" ON "advance_cash_records" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_jobs_requested_by_idx" ON "ai_jobs" USING btree ("requested_by");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_jobs_status_idx" ON "ai_jobs" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "per_diem_records_trip_id_idx" ON "per_diem_records" USING btree ("trip_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "exchange_rate_cache_pair_idx" ON "exchange_rate_cache" USING btree ("from_currency","to_currency");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "users" ADD CONSTRAINT "users_employee_level_id_employee_levels_id_fk" FOREIGN KEY ("employee_level_id") REFERENCES "public"."employee_levels"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "users" ADD CONSTRAINT "users_manager_id_users_id_fk" FOREIGN KEY ("manager_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trips" ADD CONSTRAINT "trips_approver_id_users_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trips" ADD CONSTRAINT "trips_deleted_by_id_users_id_fk" FOREIGN KEY ("deleted_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_advance_cash_sub_category_id_advance_cash_sub_categories_id_fk" FOREIGN KEY ("advance_cash_sub_category_id") REFERENCES "public"."advance_cash_sub_categories"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_deleted_by_id_users_id_fk" FOREIGN KEY ("deleted_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trips_owner_id_status_idx" ON "trips" USING btree ("owner_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trips_start_date_idx" ON "trips" USING btree ("start_date");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trips" ADD CONSTRAINT "trips_project_code_unique" UNIQUE("project_code");
EXCEPTION WHEN duplicate_object OR duplicate_table THEN null; END $$;
