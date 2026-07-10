---
name: Running a single Playwright e2e test
description: How to verify one web e2e test when bash reaps long runs and the workflow limit blocks new workflows
---

The rule: to verify a single web Playwright test, make its describe self-sufficient (own sign-in + own `test.use({ storageState })` file written in its beforeAll) and run it foreground, time-boxed: `cd artifacts/expense-tracker && timeout 103 npx playwright test <spec> -g "<title>" --workers=1`. A one-test run completes in ~40s (global-setup api-server build is only ~4s when dev servers are already up, thanks to reuseExistingServer).

**Why:**
- Detached background runs (`nohup`, even `setsid ... & disown`) are reaped by the sandbox shortly after the bash session ends — the log freezes mid-global-setup and `ps` shows no playwright process.
- The workflow limit (10 max, project already over it) blocks `configureWorkflow` for BOTH new workflows AND updates to existing ones, so a temporary e2e workflow is not an option.
- `--grep` skips other describes' beforeAll hooks, so a test that relies on a storage-state file written by an earlier describe (document-order pattern used in mobile-viewport.spec.ts) fails standalone unless it signs in itself.

**How to apply:** when adding a new e2e describe you intend to run in isolation, give it its own `*-state.json` in os.tmpdir() and a beforeAll that does `signInAs` + `ctx.storageState({ path })`; note global-setup only pre-creates empty `*-clerk-state.json` files, other names are fine because beforeAll runs before the test context opens the file.
