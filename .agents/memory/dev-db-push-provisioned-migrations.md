---
name: Dev DB is push-provisioned; new migrations are baselined not run
description: Adding a Drizzle migration file does not change the dev database; you must apply the DDL directly
---

The development Postgres DB is provisioned via `drizzle-kit push`, not by running migrations.
On api-server startup, `runMigrations` baselines: it inspects `meta/_journal.json` and records
every listed migration as already-applied in `drizzle.__drizzle_migrations` **without executing
the SQL**. So when you add a new migration file (e.g. `0009_*.sql`) + journal entry, the dev DB
gets the row marked applied but the `ALTER TABLE` never runs — the column will be missing.

**Why:** migrations exist for fresh/production DBs; the dev DB schema is kept in sync by push.
This is why snapshots only exist for 0000-0006 and 0007/0008 are manual push-mirror SQL.

**How to apply:** after adding a schema column + migration, also apply the DDL directly to the
dev DB (use the idempotent `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` from the migration via
`executeSql`). Verify with an `information_schema.columns` query. The migration file still matters
for fresh/prod DBs, so keep it and the journal entry.

**Don't forget the journal:** a new `00NN_*.sql` file is invisible to `migrate()` (and to the
schema-drift test in `migrations.test.ts` and the trip-reminders e2e fresh-DB tests) until it has
an entry in `lib/db/drizzle/meta/_journal.json`. Creating the SQL + dev ALTER + migrate-prod.ts
but skipping the journal entry makes everything look fine locally while fresh-DB tests fail with
"column does not exist". Always add the journal entry (next `idx`, matching `tag`) in the same edit.
