import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { logger } from "./logger";
import { setMigrationOk, setMigrationFailed } from "./migrationStatus";

interface JournalEntry {
  tag: string;
  when: number;
}

// Arbitrary, stable key for the advisory lock that serializes baselining across
// concurrent server instances. Any constant works as long as it is unique to
// this purpose.
const BASELINE_ADVISORY_LOCK_KEY = 947_215_336;

/**
 * Both the development and production databases were originally provisioned with
 * `drizzle-kit push`, which applies the schema directly without recording any
 * rows in drizzle's `__drizzle_migrations` bookkeeping table. When the migrator
 * later runs against such a database it sees an empty history and tries to apply
 * every migration from scratch — including non-idempotent statements like
 * `ALTER TABLE ... ADD COLUMN` — which fail with "already exists" and abort
 * startup.
 *
 * To make startup restart-proof, we baseline a database that was push-provisioned
 * AT HEAD: if the schema is already fully up to date but the migration history is
 * empty, we record every current migration as already applied so the migrator
 * skips them. We deliberately require the schema to be at head (verified via a
 * sentinel column from the most recent migration) before baselining — a
 * behind-head database must NOT be blanket-baselined, or required migrations
 * would be silently skipped. A genuinely fresh database (no app schema) is left
 * untouched so the migrator builds everything normally.
 */
async function baselineIfProvisioned(migrationsFolder: string): Promise<void> {
  // Two sentinels:
  //  - `has_core`: a core table that always exists once provisioned at all.
  //  - `at_head`:  a column introduced by the most recent migration
  //    (0014 → budget_categories.participant_user_id). Its presence means the
  //    push-provisioned schema is already up to date with the latest migration.
  const sentinelRes = await db.execute<{
    has_core: boolean | null;
    at_head: boolean | null;
  }>(sql`
    SELECT
      to_regclass('public.trips') IS NOT NULL AS has_core,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'budget_categories'
          AND column_name = 'participant_user_id'
      ) AS at_head
  `);
  const hasCore = sentinelRes.rows[0]?.has_core === true;
  const atHead = sentinelRes.rows[0]?.at_head === true;

  if (!hasCore) {
    // Fresh database — let the migrator create everything from scratch.
    return;
  }
  if (!atHead) {
    // Provisioned but not at head: blanket baselining would silently skip the
    // missing migrations. Leave history empty and let the migrator decide
    // (failing loudly is safer than skipping required schema changes).
    logger.warn(
      "Database is provisioned but not at head; skipping baseline so the migrator runs normally",
    );
    return;
  }

  // Ensure drizzle's bookkeeping table exists before inspecting/writing it.
  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf-8")) as {
    entries: JournalEntry[];
  };

  // Single-writer, all-or-nothing: take an advisory lock (auto-released at
  // transaction end), re-check the history under the lock, then bulk-insert.
  // This prevents concurrent instances from double-baselining and guarantees a
  // partial write can never leave a high-timestamp row that suppresses needed
  // migrations.
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${BASELINE_ADVISORY_LOCK_KEY})`);

    const historyRes = await tx.execute<{ count: number }>(
      sql`SELECT count(*)::int AS count FROM "drizzle"."__drizzle_migrations"`,
    );
    if ((historyRes.rows[0]?.count ?? 0) > 0) {
      // Another instance baselined first, or history already tracked.
      return;
    }

    for (const entry of journal.entries) {
      const sqlPath = path.join(migrationsFolder, `${entry.tag}.sql`);
      const content = fs.readFileSync(sqlPath, "utf-8");
      // drizzle stores the sha256 of the raw migration file content.
      const hash = crypto.createHash("sha256").update(content).digest("hex");
      await tx.execute(sql`
        INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at)
        VALUES (${hash}, ${entry.when})
      `);
    }

    logger.warn(
      { baselinedCount: journal.entries.length },
      "Existing at-head schema with empty migration history detected; baselined current migrations as already applied",
    );
  });
}

export async function runMigrations(): Promise<void> {
  const migrationsFolder = path.join(__dirname, "drizzle");

  logger.info({ migrationsFolder }, "Running database migrations");

  try {
    await baselineIfProvisioned(migrationsFolder);
    await migrate(db, { migrationsFolder });
    setMigrationOk();
    logger.info("Database migrations applied successfully");
  } catch (err) {
    setMigrationFailed(err);
    logger.error(
      {
        event: "MIGRATION_FAILED",
        err,
        migrationsFolder,
      },
      "DATABASE MIGRATION FAILED — server cannot start safely",
    );
    throw err;
  }
}
