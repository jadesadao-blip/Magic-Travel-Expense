-- Baseline: the original tables that were created via `drizzle push` before
-- migration tracking began. All CREATE TABLE statements use IF NOT EXISTS so
-- this is safe to run against databases that already have the schema (e.g.
-- push-provisioned dev/prod DBs where these tables pre-exist).

CREATE TABLE IF NOT EXISTS "users" (
        "id"                     serial PRIMARY KEY NOT NULL,
        "clerk_user_id"          text NOT NULL,
        "employee_code"          text,
        "full_name"              text NOT NULL,
        "email"                  text,
        "role"                   text NOT NULL DEFAULT 'EMPLOYEE',
        "department"             text,
        "position"               text,
        "default_exchange_rates" jsonb,
        "created_at"             timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at"             timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT "users_clerk_user_id_unique" UNIQUE("clerk_user_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trips" (
        "id"             serial PRIMARY KEY NOT NULL,
        "owner_id"       integer NOT NULL,
        "trip_name"      text NOT NULL,
        "destination"    text,
        "start_date"     date NOT NULL,
        "end_date"       date NOT NULL,
        "base_currency"  text NOT NULL DEFAULT 'LAK',
        "status"         text NOT NULL DEFAULT 'DRAFT',
        "exchange_rates" jsonb NOT NULL DEFAULT '[]',
        "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at"     timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "budget_categories" (
        "id"               serial PRIMARY KEY NOT NULL,
        "trip_id"          integer NOT NULL,
        "category_name"    text NOT NULL,
        "allocated_amount" double precision NOT NULL DEFAULT 0,
        "sub_item"         text,
        "currency"         text NOT NULL DEFAULT 'LAK',
        "rate_snapshot"    double precision NOT NULL DEFAULT 1,
        "created_at"       timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "master_categories" (
        "id"            serial PRIMARY KEY NOT NULL,
        "name"          text NOT NULL,
        "display_order" integer NOT NULL DEFAULT 0,
        "is_active"     boolean NOT NULL DEFAULT true,
        "created_at"    timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at"    timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daily_expenses" (
        "id"            serial PRIMARY KEY NOT NULL,
        "trip_id"       integer NOT NULL,
        "category_id"   integer,
        "expense_date"  date NOT NULL,
        "description"   text NOT NULL DEFAULT '',
        "amount_paid"   double precision NOT NULL DEFAULT 0,
        "currency"      text NOT NULL DEFAULT 'LAK',
        "exchange_rate" double precision NOT NULL DEFAULT 1,
        "amount_lak"    double precision NOT NULL DEFAULT 0,
        "is_no_bill"    boolean NOT NULL DEFAULT false,
        "remark"        text,
        "created_at"    timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at"    timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "attachments" (
        "id"         serial PRIMARY KEY NOT NULL,
        "expense_id" integer NOT NULL,
        "file_type"  text NOT NULL,
        "file_url"   text NOT NULL,
        "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trip_templates" (
        "id"            serial PRIMARY KEY NOT NULL,
        "name"          text NOT NULL,
        "description"   text,
        "base_currency" text NOT NULL DEFAULT 'LAK',
        "categories"    jsonb NOT NULL DEFAULT '[]',
        "created_at"    timestamp with time zone NOT NULL DEFAULT now()
);
