/**
 * Integration test: all SQL migration files apply cleanly to a fresh database.
 *
 * Strategy
 * --------
 * 1. CREATE a disposable PostgreSQL database (migration_smoke_<timestamp>)
 *    whose drizzle.__drizzle_migrations table does not yet exist.
 * 2. Run drizzle's migrate() — the same function called by the server's
 *    runMigrations() — against this fresh database.  The 0000_baseline_tables
 *    migration creates all original tables from scratch, and subsequent
 *    migrations layer incremental changes on top.  Because drizzle always
 *    stores state in "drizzle"."__drizzle_migrations" (explicit schema,
 *    independent of search_path), a fresh database is required to guarantee
 *    an empty migration log.  A dedicated schema inside the shared database
 *    cannot satisfy this requirement.
 * 3. Assert every expected table and key column exists, including the 0006
 *    multi-currency settlement columns.
 * 4. Drift-detect: derive the complete expected schema from the Drizzle
 *    TypeScript table definitions and fail if any table or column present in
 *    the schema is absent from the migrated database.  This catches push-only
 *    additions that were never captured in a migration file.
 * 5. DROP the disposable database unconditionally on teardown.
 *
 * NOTE: This test hits a real Postgres instance via DATABASE_URL and requires
 * CREATEDB privilege (which the postgres superuser has).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getTableName, getTableColumns, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "@workspace/db/schema";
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

/**
 * Fetch columns for multiple tables in a single round-trip.
 * Returns a Map of tableName → Set<columnName>.
 */
async function getAllColumnsForTables(
  pool: pg.Pool,
  tables: string[],
): Promise<Map<string, Set<string>>> {
  if (tables.length === 0) return new Map();
  const { rows } = await pool.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = ANY($1::text[])`,
    [tables],
  );
  const result = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!result.has(row.table_name)) result.set(row.table_name, new Set());
    result.get(row.table_name)!.add(row.column_name);
  }
  return result;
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

// ---------------------------------------------------------------------------
// Tables that must exist after all migrations have run
// ---------------------------------------------------------------------------
const EXPECTED_TABLES = [
  // created by migration 0000_baseline_tables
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
  // created by migration 0013
  "activities",
];

// ---------------------------------------------------------------------------
// Spot-check columns: key fields added by specific migrations
// ---------------------------------------------------------------------------
const EXPECTED_COLUMNS: Record<string, string[]> = {
  // migration 0000_add_budget_amount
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
    // push-only columns backfilled by migration 0008:
    "is_auto_generated",
    "participant_user_id",
    // added by migration 0013:
    "activity_id",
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
    // push-only columns present in baseline and backfilled by migration 0007
    "position",
    "default_exchange_rates",
  ],
  // migration 0008 — push-only columns backfilled
  exchange_logs: ["direction"],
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
  export_logs: ["user_id", "exported_at", "filters", "format", "trip_count", "expense_count"],
  // push-only columns present in baseline and backfilled by migration 0007;
  // participant_user_id added by migration 0013 (stable per-traveller owner)
  budget_categories: ["sub_item", "currency", "rate_snapshot", "participant_user_id"],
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

    // 2. Run drizzle's migrate() against the fresh database.  The baseline
    //    migration (0000_baseline_tables) creates the original tables, and
    //    subsequent migrations layer incremental changes on top — no manual
    //    schema setup is needed.
    const freshDbUrl = process.env.DATABASE_URL.replace(/\/[^/?]+(\?|$)/, `/${DB_NAME}$1`);
    pool = new Pool({ connectionString: freshDbUrl });
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  }, 120_000);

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
  }, 60_000);

  // -------------------------------------------------------------------------
  // Per-migration assertions
  // -------------------------------------------------------------------------

  it("applies migration 0000_baseline_tables: creates base tables", async () => {
    const tables = await getTablesInPublic(pool);
    for (const table of ["users", "trips", "budget_categories", "master_categories", "daily_expenses", "attachments", "trip_templates"]) {
      expect(tables, `Table "${table}" should exist after baseline migration`).toContain(table);
    }
  });

  it("applies migration 0000_add_budget_amount: adds budget_amount to daily_expenses", async () => {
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

  it("applies migration 0008: adds push-only is_auto_generated / participant_user_id to daily_expenses and direction to exchange_logs", async () => {
    const dailyCols = await getColumnsForTable(pool, "daily_expenses");
    expect(dailyCols, "daily_expenses.is_auto_generated should exist after migration 0008").toContain("is_auto_generated");
    expect(dailyCols, "daily_expenses.participant_user_id should exist after migration 0008").toContain("participant_user_id");

    const exchangeCols = await getColumnsForTable(pool, "exchange_logs");
    expect(exchangeCols, "exchange_logs.direction should exist after migration 0008").toContain("direction");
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

  it("applies migration 0014: adds participant_user_id to budget_categories", async () => {
    const budgetCols = await getColumnsForTable(pool, "budget_categories");
    expect(
      budgetCols,
      "budget_categories.participant_user_id should exist after migration 0014",
    ).toContain("participant_user_id");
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
    const tableNames = Object.keys(EXPECTED_COLUMNS);
    const allCols = await getAllColumnsForTables(pool, tableNames);
    for (const [table, expectedCols] of Object.entries(EXPECTED_COLUMNS)) {
      const cols = allCols.get(table) ?? new Set<string>();
      for (const col of expectedCols) {
        expect(
          [...cols],
          `Column "${table}.${col}" should exist after running all migrations`,
        ).toContain(col);
      }
    }
  }, 60_000);

  // -------------------------------------------------------------------------
  // Schema drift detection
  //
  // Derive the complete expected schema directly from the Drizzle TypeScript
  // table definitions and verify that every table and column declared there is
  // reachable from the full migration chain.  This guards against push-only
  // additions that were applied to a live DB but never committed to a migration
  // file — those columns would be absent from any fresh deployment.
  // -------------------------------------------------------------------------

  it("no schema drift: every table and column in the Drizzle schema is present after running all migrations", async () => {
    // Build the expected schema from the Drizzle TypeScript table definitions.
    const expectedSchema: Map<string, string[]> = new Map();
    for (const value of Object.values(schema)) {
      if (!is(value, PgTable)) continue;
      const tableName = getTableName(value);
      const columns = getTableColumns(value);
      const columnNames = Object.values(columns).map((col) => col.name);
      expectedSchema.set(tableName, columnNames);
    }

    // Introspect the actual database after running all migrations.
    const actualTables = await getTablesInPublic(pool);

    // Batch-fetch all columns for all known tables in one round-trip.
    const allActualCols = await getAllColumnsForTables(pool, [...actualTables]);

    const missingTables: string[] = [];
    const missingColumns: string[] = [];

    for (const [tableName, expectedCols] of expectedSchema) {
      if (!actualTables.has(tableName)) {
        missingTables.push(tableName);
        continue;
      }
      const actualCols = allActualCols.get(tableName) ?? new Set<string>();
      for (const col of expectedCols) {
        if (!actualCols.has(col)) {
          missingColumns.push(`${tableName}.${col}`);
        }
      }
    }

    const errors: string[] = [];
    if (missingTables.length > 0) {
      errors.push(
        `Tables present in Drizzle schema but absent from the migrated DB (add a migration to create them):\n` +
          missingTables.map((t) => `  - ${t}`).join("\n"),
      );
    }
    if (missingColumns.length > 0) {
      errors.push(
        `Columns present in Drizzle schema but absent from the migrated DB (add a migration to add them):\n` +
          missingColumns.map((c) => `  - ${c}`).join("\n"),
      );
    }

    if (errors.length > 0) {
      throw new Error(
        `Schema drift detected — the migration chain does not produce the schema that Drizzle expects.\n\n` +
          errors.join("\n\n") +
          `\n\nFix: capture every push-only change in a new SQL migration file under lib/db/drizzle/ ` +
          `and register it in lib/db/drizzle/meta/_journal.json.`,
      );
    }
  }, 60_000);
});
