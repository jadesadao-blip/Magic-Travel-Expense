---
name: Migration / e2e DB hook timeouts under parallel load
description: Why api-server e2e beforeAll/afterAll DB hooks need long timeouts, and how they surface as the in-app "1 failed" test pill
---

# e2e DB-setup hooks must tolerate cold Neon under parallel load

api-server e2e tests that spin up a disposable database in `beforeAll`
(CREATE DATABASE + full `migrate()` + seed) and tear it down in `afterAll`
(DROP DATABASE) must use generous hook timeouts:

- `beforeAll` (CREATE DB + full migrate + seed): **120_000ms**
- `afterAll` (DROP DB): **60_000ms** (default hook timeout is ~10s — too short)

**Why:** Neon cold-start under parallel vmForks load can take 100s+. A hook
that exceeds its timeout is reported by vitest as **1 failed** (the hook) and
its tests as **skipped** — NOT as passing. Migration column introspection: do
N sequential `getColumnsForTable` calls → batch into `getAllColumnsForTables`
(single `ANY` query) to cut hook time.

**How to apply:** Any new `*.e2e.test.ts` with a CREATE/DROP-DATABASE hook
must copy these timeouts. `trip-reminders-binary.e2e.test.ts` is the
reference; keep siblings (e.g. `trip-reminders.e2e.test.ts`) in lockstep.

## The in-app "1 failed / N passed" pill is fed by a concurrent vitest --watch

The expense-tracker web app renders a DEV-ONLY `TestStatusWidget`
(`src/dev/TestStatusWidget.tsx`) that streams live results over SSE from the
api-server's `VitestWatcher` (`src/lib/vitest-watcher.ts`), which runs
`vitest --watch` (TZ=America/New_York) **concurrently with the running dev
server**. So a red pill like "1 failed / 1323 passed" can appear even when the
`test-api-server` CI workflow (`vitest run`, UTC) is fully green — because the
watcher runs under extra load (dev server + cold Neon) that trips an e2e
`beforeAll` DB hook. Signature to recognize: `1 failed + N passed + 2 skipped`
= a beforeAll hook timeout in a 2-test e2e file, not a real assertion failure.

**How to apply:** When the user reports the in-app test pill showing "1
failed", first confirm the standalone suite is green under both UTC and
America/New_York; if so, the culprit is a flaky e2e DB hook timeout, not a
code bug — bump the hook timeout rather than chasing an assertion.

## The pill is now scoped to the deterministic suite via VITEST_PILL

`vitest-watcher.ts` spawns its `vitest --watch` child with env `VITEST_PILL=1`.
`vitest.config.ts` reads that flag and, ONLY when set, appends
`['**/*.e2e.test.ts', '**/migrations.test.ts']` to `configDefaults.exclude`, so
the four DB-dependent flaky files (3 e2e + migrations) never run in the pill.

**Why:** Those files need a real cold Neon DB and time out under concurrent
load, making the pill perpetually red for no real reason (`red≠real bug`).

**How to apply:** Full e2e still runs in CI — the workflows (`test-api-server`,
`api-migration-test`, `check-all`) call `vitest run` WITHOUT `VITEST_PILL`, so
never export `VITEST_PILL` globally in the runner or CI e2e/migrations get
excluded. Any NEW flaky DB-only test that should stay out of the dev pill must
match one of those two globs (or extend the `pillExclude` list).
