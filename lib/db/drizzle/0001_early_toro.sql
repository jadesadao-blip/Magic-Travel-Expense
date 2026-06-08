CREATE TABLE "master_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "position" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_url" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "language_preference" text DEFAULT 'lo';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "default_exchange_rates" jsonb;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "sub_item" text;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "currency" text DEFAULT 'LAK' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD COLUMN "rate_snapshot" double precision DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_expenses" ADD CONSTRAINT "daily_expenses_category_id_budget_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."budget_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "budget_categories_trip_id_idx" ON "budget_categories" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "daily_expenses_trip_id_idx" ON "daily_expenses" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "daily_expenses_expense_date_idx" ON "daily_expenses" USING btree ("expense_date");