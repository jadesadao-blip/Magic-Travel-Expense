---
name: Migration baseline for push-provisioned DBs
description: Why api-server startup auto-migrate crashed on existing DBs and the baseline approach that fixes it
---

# Auto-migrate on startup vs. push-provisioned databases

**Rule:** When a DB was originally built with `drizzle-kit push` (schema applied
directly, `drizzle.__drizzle_migrations` left empty) and the app later runs
drizzle `migrate()` on startup, the migrator sees an empty history and re-runs
every migration from 0000 — crashing on the first non-idempotent statement
(`ALTER TABLE ... ADD COLUMN`) with "already exists" and aborting boot.

**Why:** Both dev and prod for this project were push-provisioned, so the schema
existed but had no migration records. Migrations 0000–0004 are NOT idempotent;
only 0005+ use `IF NOT EXISTS` / `DO $$ EXCEPTION` guards.

**How to apply:** `runMigrations()` baselines before calling `migrate()`:
- Only baseline when the schema is **at head** — gate on a core table
  (`public.trips`) AND a sentinel column from the *latest* migration
  (`trip_settlements.net_expense_usd`). A behind-head DB must NOT be blanket
  baselined or required migrations get silently skipped.
- Insert one `__drizzle_migrations` row per journal entry (hash = sha256 of the
  raw migration file content, created_at = entry `when`). Do it inside a
  transaction guarded by `pg_advisory_xact_lock` with an in-txn empty-history
  re-check, so concurrent instances can't double-baseline and a partial write
  can't suppress migrations.
- A truly fresh DB (no `public.trips`) is left untouched so `migrate()` builds
  everything.

**drizzle skip logic gotcha:** `migrate()` reads only `max(created_at)` once and
applies migrations where `folderMillis > that max`. The journal `when` values are
non-monotonic (0004 `when` is LARGER than 0005/0006), so after baselining, max =
0004's `when` and 0005/0006 are skipped — fine here because the schema already
has them. But a *future* migration with a `when` lower than 0004's would be
silently skipped; new migrations must keep `when` greater than the largest
existing value (true for any timestamp created now).
