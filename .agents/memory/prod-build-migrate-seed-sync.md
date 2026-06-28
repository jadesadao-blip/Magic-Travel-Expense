---
name: Prod build migrate/seed column sync
description: Why production publish builds fail with "column does not exist" and how migrate-prod.ts must track schema column additions.
---

# Prod build: migrate-prod.ts must track every new schema column

The production publish pipeline runs, in order:
1. `scripts/src/migrate-prod.ts` — a HAND-MAINTAINED idempotent script of
   `ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS` statements. It is
   NOT generated from the drizzle migration files; it is a parallel list.
2. `scripts/src/seed-all.ts` — seeds reference data and company users. It does
   `db.select().from(usersTable)` (and similar), which selects the FULL schema
   column set defined in `lib/db/src/schema/*`.

**The trap:** when a new column is added to a `lib/db` schema (and a drizzle
migration file like `0009_needs_profile_update.sql`), the dev DB gets it via
push/baseline, but `migrate-prod.ts` does NOT automatically. On the next
publish, migrate-prod runs (skips the unknown column), then seed-all's
full-schema `select()` hits prod where the column is missing →
`error 42703 column "<x>" does not exist` → seed exits 1 → build FAILS at the
seed step (migration step itself reports "✅ Migration complete").

**Why:** migrate-prod.ts is a separate hand-list from the drizzle migrations;
the two drift apart silently because nothing enforces parity.

**How to apply:** any time a column is added to a `lib/db` schema table, add a
matching `ALTER TABLE "<t>" ADD COLUMN IF NOT EXISTS ...` to migrate-prod.ts
(match the migration SQL's type/default exactly). The fix self-heals on the
next publish — migrate-prod adds the column before seed-all selects it. Do not
hand-patch the production DB; let the build's migrate-prod step do it.

Historic gaps found (same failure each time — a new users column reached the
schema but not migrate-prod.ts, so seed-all's full-row select() 42703'd on prod):
- 0004-batch only: status, gender, employee_level_id, manager_id ensured;
  phone, avatar_url, language_preference, position, default_exchange_rates,
  needs_profile_update (from 0001/0007/0009) were missing.
- Profile-name columns first_name, last_name, nick_name were missing.
