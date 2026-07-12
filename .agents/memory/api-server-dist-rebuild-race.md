---
name: api-server dist rebuild race between e2e workflows
description: Concurrent e2e workflows clean/rebuild artifacts/api-server/dist, breaking each other's webServer start
---
Multiple Playwright suites (check-all, e2e-expense-tracker, mobile e2e globalSetup) each run `pnpm --filter @workspace/api-server run build`, and build.mjs cleans `dist/` first. If two suites overlap, one suite's webServer `pnpm run start` can hit the window where `dist/index.mjs` is deleted → `MODULE_NOT_FOUND` webServer failure that looks like a product bug.

**Why:** e2e-tab-navigation-roles failed 3 times in a row with MODULE_NOT_FOUND while check-all was running its web e2e phase; passed cleanly (5/5) once check-all finished.

**How to apply:** never run mobile e2e workflows concurrently with check-all or e2e-expense-tracker; if webServer fails with MODULE_NOT_FOUND on dist/index.mjs, wait for other suites to finish and rerun before investigating. Also: /tmp/logs files are only updated by refresh_all_logs — tailing without refreshing shows a stale previous run.
