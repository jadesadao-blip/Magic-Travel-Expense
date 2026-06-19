/**
 * Integration test: all SQL migration files apply cleanly to a fresh database.
 *
 * Strategy
 * --------
 * 1. CREATE a disposable PostgreSQL database (migration_smoke_<timestamp>)
 *    whose drizzle.__drizzle_migrations table does not yet exist.
 * 2. Connect to it and bootstrap the "pre-migration" base tables — these
 *    existed before drizzle migration tracking began (created via drizzle push)
 *    and are referenced by ALTER TABLE statements in the migration SQL files.
 *    They must live in the public schema so that migration 0004's explicit
 *    `REFERENCES "public"."<table>"` FK constraints resolve correctly.
 * 3. Run drizzle's migrate() — the same function called by the server's
 *    runMigrations() — against this fresh database.  Because drizzle always
 *    stores state in "drizzle"."__drizzle_migrations" (explicit schema,
 *    independent of search_path), a fresh database is required to guarantee
 *    an empty migration log.  A dedicated schema inside the shared database
 *    cannot satisfy this requirement.
 * 4. Assert every expected table and key column exists, including the 0006
 *    multi-currency settlement columns.
 * 5. DROP the disposable database unconditionally on teardown.
 *
 * Why BASE_SCHEMA_SQL is still needed
 * ------------------------------------
 * The initial tables (users, trips, etc.) were created via `drizzle push`
 * before migration tracking started.  They do not appear in any migration
 * SQL file — only ALTER TABLE diffs against them do.  Until a "baseline"
 * migration is added to the chain, they must be created before migrate()
 * runs.  This is documented as a follow-up task.
 *
 * NOTE: This test hits a real Postgres instance via DATABASE_URL and requires
 * CREATEDB privilege (which the postgres superuser has).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "path";
import { fileURLToPath } from "url";

const { Client, Pool } = pg;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Parse the host:port / host components out of a postgres: connection string. */
function parseBaseUrl(connectionString: string): string {
  const u = new URL(connectionString);
  return `${u.protocol}//${u.username}:${u.password}@${u.host}/postgres${u.search}`;
}

/** Query information_schema for table names in the public schema of a pool. */
async function getTablesInPublic(pool: pg.Pool): Promise<Set<string>> {
  const { rows } = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'`,
  );
  return new Set(rows.map((r) => r.table_name));
}

/** Query information_schema for column names of a table in the public schema. */
async function getColumnsForTable(
  pool: pg.Pool,
  table: string,
): Promise<Set<string>> {
  const { rows } = await pool.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name   = $1`,
    [table],
  );
  return new Set(rows.map((r) => r.column_name));
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DB_NAME = `migration_smoke_${Date.now()}`;

// Resolve the migrations folder relative to this source file:
//   src/tests/ → src/ → artifacts/api-server/ → artifacts/ → workspace root
//   → lib/db/drizzle/
const MIGRATIONS_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../lib/db/drizzle",
);

/**
 * The "pre-migration" base schema.
 *
 * These tables were created via `drizzle push` before migration tracking began.
 * The 0000 snapshot records their state; the SQL migration files contain only
 * incremental diffs (ALTER TABLE, etc.) against them.
 *
 * Columns added by migration files (e.g. budget_amount added by 0000) are
 * intentionally omitted so the migrations actually have something to do.
 *
 * NOTE: A follow-up task should add a proper "baseline" migration so that the
 * full schema is self-contained and does not require this handcrafted setup.
 */
const BASE_SCHEMA_SQL = /* sql */ `
  CREATE TABLE users (
    id              serial PRIMARY KEY,
    clerk_user_id   text NOT NULL UNIQUE,
    employee_code   text,
    full_name       text NOT NULL,
    email           text,
    role            text NOT NULL DEFAULT 'EMPLOYEE',
    department      text,
    created_at      timestamp with time zone NOT NULL DEFAULT now(),
    updated_at      timestamp with time zone NOT NULL DEFAULT now()
  );

  CREATE TABLE trips (
    id             serial PRIMARY KEY,
    owner_id       integer NOT NULL,
    trip_name      text NOT NULL,
    destination    text,
    start_date     date NOT NULL,
    end_date       date NOT NULL,
    base_currency  text NOT NULL DEFAULT 'LAK',
    status         text NOT NULL DEFAULT 'DRAFT',
    exchange_rates jsonb NOT NULL DEFAULT '[]',
    created_at     timestamp with time zone NOT NULL DEFAULT now(),
    updated_at     timestamp with time zone NOT NULL DEFAULT now()
  );

  CREATE TABLE budget_categories (
    id               serial PRIMARY KEY,
    trip_id          integer NOT NULL,
    category_name    text NOT NULL,
    allocated_amount double precision NOT NULL DEFAULT 0,
    created_at       timestamp with time zone NOT NULL DEFAULT now()
  );

  CREATE TABLE master_categories (
    id            serial PRIMARY KEY,
    name          text NOT NULL,
    display_order integer NOT NULL DEFAULT 0,
    is_active     boolean NOT NULL DEFAULT true,
    created_at    timestamp with time zone NOT NULL DEFAULT now(),
    updated_at    timestamp with time zone NOT NULL DEFAULT now()
  );

  CREATE TABLE daily_expenses (
    id            serial PRIMARY KEY,
    trip_id       integer NOT NULL,
    category_id   integer,
    expense_date  date NOT NULL,
    description   text NOT NULL DEFAULT '',
    amount_paid   double precision NOT NULL DEFAULT 0,
    currency      text NOT NULL DEFAULT 'LAK',
    exchange_rate double precision NOT NULL DEFAULT 1,
    amount_lak    double precision NOT NULL DEFAULT 0,
    is_no_bill    boolean NOT NULL DEFAULT false,
    remark        text,
    created_at    timestamp with time zone NOT NULL DEFAULT now(),
    updated_at    timestamp with time zone NOT NULL DEFAULT now()
  );

  CREATE TABLE attachments (
    id         serial PRIMARY KEY,
    expense_id integer NOT NULL,
    file_type  text NOT NULL,
    file_url   text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now()
  );

  CREATE TABLE trip_templates (
    id            serial PRIMARY KEY,
    name          text NOT NULL,
    description   text,
    base_currency text NOT NULL DEFAULT 'LAK',
    categories    jsonb NOT NULL DEFAULT '[]',
    created_at    timestamp with time zone NOT NULL DEFAULT now()
  );
`;

// ---------------------------------------------------------------------------
// Tables that must exist after all migrations have run
// ---------------------------------------------------------------------------
const EXPECTED_TABLES = [
  // pre-tracking base tables
  "users",
  "trips",
  "budget_categories",
  "master_categories",
  "daily_expenses",
  "attachments",
  "trip_templates",
  // created by migration 0004
  "employee_levels",
  "trip_status_history",
  "advance_cash_sub_categories",
  "overseas_allowances",
  "exchange_logs",
  "notifications",
  "trip_settlements",
  "advance_cash_records",
  "ai_jobs",
  "per_diem_records",
  "exchange_rate_cache",
  "trip_code_sequences",
  "company_settings",
  "trip_collaborators",
  // created by migration 0005
  "export_logs",
];

// ---------------------------------------------------------------------------
// Spot-check columns: key fields added by specific migrations
// ---------------------------------------------------------------------------
const EXPECTED_COLUMNS: Record<string, string[]> = {
  // migration 0000
  daily_expenses: [
    "budget_amount",
    // also added by 0004:
    "advance_cash_sub_category_id",
    "room_type",
    "room_occupants",
    "split_method",
    "split_details",
    "recorded_by",
    "recorded_by_user_id",
    "deleted_at",
    "deleted_by_id",
  ],
  // migration 0001 (+ 0004 + 0007)
  users: [
    "phone",
    "avatar_url",
    "language_preference",
    "status",
    "gender",
    "employee_level_id",
    "manager_id",
    // push-only columns backfilled by migration 0007
    "position",
    "default_exchange_rates",
  ],
  // migrations 0002, 0003, 0004
  trips: [
    "plan_edited",
    "rejection_note",
    "participants",
    "approver_id",
    "advance_amount",
    "deleted_at",
    "per_diem_enabled",
    "project_code",
  ],
  // migration 0004
  master_categories: ["suggestions_mode", "sub_item_suggestions"],
  // migration 0005
  export_logs: ["user_id", "exported_at", "filters", "trip_count", "expense_count"],
  // migration 0007 — push-only columns backfilled
  budget_categories: ["sub_item", "currency", "rate_snapshot"],
  // migration 0006 — the primary regression target
  trip_settlements: [
    "advance_usd",
    "exchanged_usd",
    "remaining_usd",
    "advance_fcy",
    "spent_fcy",
    "remaining_fcy",
    "returned_fcy_as_usd",
    "returned_usd",
    "returned_fcy",
    "fcy_code",
    "closing_rate",
    "net_expense_usd",
  ],
};

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe("database migrations", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL must be set to run migration tests");
    }

    // 1. CREATE a disposable database so drizzle.__drizzle_migrations is
    //    absent and migrate() will run the full chain from scratch.
    //    CREATE DATABASE must be executed outside a transaction block.
    const adminClient = new Client({ connectionString: parseBaseUrl(process.env.DATABASE_URL) });
    await adminClient.connect();
    await adminClient.query(`CREATE DATABASE "${DB_NAME}"`);
    await adminClient.end();

    // 2. Connect to the fresh database and bootstrap the pre-tracking base
    //    tables in its public schema.  Migration 0004 contains FK constraints
    //    that explicitly reference "public".<table>, so the base tables must
    //    live here.
    const freshDbUrl = process.env.DATABASE_URL.replace(/\/[^/?]+(\?|$)/, `/${DB_NAME}$1`);
    const setupClient = new Client({ connectionString: freshDbUrl });
    await setupClient.connect();
    await setupClient.query(BASE_SCHEMA_SQL);
    await setupClient.end();

    // 3. Run drizzle's migrate() — the same code path as runMigrations() on
    //    the server.  The fresh database has no drizzle.__drizzle_migrations
    //    table, so migrate() creates it and applies all SQL files in journal
    //    order (derived from lib/db/drizzle/meta/_journal.json internally).
    pool = new Pool({ connectionString: freshDbUrl });
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  }, 60_000);

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
    // DROP DATABASE must also be executed outside a transaction block.
    const adminClient = new Client({
      connectionString: parseBaseUrl(process.env.DATABASE_URL!),
    });
    await adminClient.connect();
    try {
      await adminClient.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
    } finally {
      await adminClient.end();
    }
  });

  // -------------------------------------------------------------------------
  // Per-migration assertions
  // -------------------------------------------------------------------------

  it("applies migration 0000: adds budget_amount to daily_expenses", async () => {
    const cols = await getColumnsForTable(pool, "daily_expenses");
    expect(cols).toContain("budget_amount");
  });

  it("applies migration 0001: adds phone / avatar_url / language_preference to users", async () => {
    const cols = await getColumnsForTable(pool, "users");
    expect(cols).toContain("phone");
    expect(cols).toContain("avatar_url");
    expect(cols).toContain("language_preference");
  });

  it("applies migration 0002: adds plan_edited to trips", async () => {
    const cols = await getColumnsForTable(pool, "trips");
    expect(cols).toContain("plan_edited");
  });

  it("applies migration 0003: adds rejection_note to trips", async () => {
    const cols = await getColumnsForTable(pool, "trips");
    expect(cols).toContain("rejection_note");
  });

  it("applies migration 0004: creates all major new tables", async () => {
    const tables = await getTablesInPublic(pool);
    for (const table of [
      "employee_levels",
      "trip_status_history",
      "advance_cash_sub_categories",
      "overseas_allowances",
      "exchange_logs",
      "notifications",
      "trip_settlements",
      "advance_cash_records",
      "ai_jobs",
      "per_diem_records",
      "exchange_rate_cache",
      "trip_code_sequences",
      "company_settings",
      "trip_collaborators",
    ]) {
      expect(tables, `Table "${table}" should exist after migration 0004`).toContain(table);
    }
  });

  it("applies migration 0004: adds suggestions_mode / sub_item_suggestions to master_categories", async () => {
    const cols = await getColumnsForTable(pool, "master_categories");
    expect(cols).toContain("suggestions_mode");
    expect(cols).toContain("sub_item_suggestions");
  });

  it("applies migration 0005: creates export_logs table", async () => {
    const tables = await getTablesInPublic(pool);
    expect(tables).toContain("export_logs");
  });

  it("applies migration 0007: adds push-only columns to budget_categories and users", async () => {
    const budgetCols = await getColumnsForTable(pool, "budget_categories");
    expect(budgetCols, "budget_categories.sub_item should exist after migration 0007").toContain("sub_item");
    expect(budgetCols, "budget_categories.currency should exist after migration 0007").toContain("currency");
    expect(budgetCols, "budget_categories.rate_snapshot should exist after migration 0007").toContain("rate_snapshot");

    const userCols = await getColumnsForTable(pool, "users");
    expect(userCols, "users.position should exist after migration 0007").toContain("position");
    expect(userCols, "users.default_exchange_rates should exist after migration 0007").toContain("default_exchange_rates");
  });

  it("applies migration 0006: adds all multi-currency settlement columns to trip_settlements", async () => {
    const cols = await getColumnsForTable(pool, "trip_settlements");
    const multicurrencyCols = [
      "advance_usd",
      "exchanged_usd",
      "remaining_usd",
      "advance_fcy",
      "spent_fcy",
      "remaining_fcy",
      "returned_fcy_as_usd",
      "returned_usd",
      "returned_fcy",
      "fcy_code",
      "closing_rate",
      "net_expense_usd",
    ];
    for (const col of multicurrencyCols) {
      expect(cols, `trip_settlements.${col} should exist after migration 0006`).toContain(col);
    }
  });

  // -------------------------------------------------------------------------
  // Full-chain assertions
  // -------------------------------------------------------------------------

  it("creates all expected tables after the full migration chain", async () => {
    const tables = await getTablesInPublic(pool);
    for (const table of EXPECTED_TABLES) {
      expect(tables, `Table "${table}" should exist`).toContain(table);
    }
  });

  it("all key columns exist across affected tables after the full chain", async () => {
    for (const [table, expectedCols] of Object.entries(EXPECTED_COLUMNS)) {
      const cols = await getColumnsForTable(pool, table);
      for (const col of expectedCols) {
        expect(
          cols,
          `Column "${table}.${col}" should exist after running all migrations`,
        ).toContain(col);
      }
    }
  });
});
