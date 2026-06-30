---
name: drizzle select() breaks reads on missing column
description: Why a missing migration column 500s detail/read pages too, not just inserts — and how that can hide unrelated UI affordances.
---

# A missing schema column breaks every read, not just writes

`db.select().from(table)` (no explicit column args) selects ALL columns defined
in the drizzle schema object. So if the schema declares a column that the live DB
does not actually have (e.g. a migration was baselined-not-run on a
push-provisioned dev DB), then **every** read through that table 500s with
`column "<x>" does not exist` — not only the INSERT that writes the new column.

**Why this matters:** a single missing migration column can present as multiple
unrelated "bugs". Real case (external trip flow): missing `activities.day_number`
made BOTH `POST /external/trips` (insert) AND `GET /external/trips/:id` (detail
read does `select().from(activitiesTable)`) return 500. The delete-trip button
lives on the detail page, so the detail 500 made delete *unreachable* — reported
by the user as a separate "cannot delete" bug.

**How to apply:** when a user reports a cluster of failures in one feature area,
check for a missing/late schema column first. Reproduce by reading the API logs
for `column ... does not exist`. Fix the dev DB with an idempotent
`ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` (the migration file + migrate-prod
already cover fresh/prod — see dev-db-push-provisioned-migrations.md). Don't
assume a "cannot delete / cannot view" report is a permissions bug before ruling
out a read-path 500.
