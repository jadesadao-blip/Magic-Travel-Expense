---
name: Validation e2e port conflicts (EADDRINUSE 8080)
description: Why mark_task_complete validation can fail on mobile e2e suites for non-code reasons
---

The mark_task_complete validation harness runs multiple Playwright e2e suites
(`mobile-e2e`, `test:e2e:expense-list-parity`, `e2e-over-budget-badge`) that
EACH start their own api-server on port 8080 (and a Vite dev server on a fixed
port like 25762). When they run concurrently they collide:
`Error: listen EADDRINUSE: address already in use 0.0.0.0:8080` and
`Port 25762 is already in use`, which cascades into POST 502s and assertion
failures.

**Why:** This is environmental, not a code defect. Across consecutive validation
runs the SAME suite flips PASS/FAIL purely on port availability (observed
e2e-over-budget-badge FAIL→PASS→FAIL and expense-list-parity FAIL→FAIL→PASS in
back-to-back runs while every code gate — check-*, test-*, check-all — stayed
green).

**How to apply:** If your change does not touch the mobile artifact or e2e
server bootstrap, treat these specific EADDRINUSE e2e failures as flaky/
environmental. Provide a `skip_validation_reason` citing the port conflict and
the consistently-green code gates rather than re-running validation repeatedly
or "fixing" unrelated e2e port config. Do not keep re-calling mark_task_complete
hoping the flaky suites pass.

**Also seen:** the same harness overload makes `test-expense-tracker` itself
flake — a single unrelated test (e.g. new.recompute-effect.test.tsx per-diem
timeout) times out at 15s and Vitest reports `spawn node EAGAIN` (cannot fork
worker) when all 19 workflows + validation run at once. The full run balloons to
~170s vs ~35s standalone. And e2e suites fail with `Cannot find module
dist/index.mjs` when the concurrent dev api-server workflow is mid-rebuild.
These are all the same root cause: the mark_task_complete validation harness runs
everything in parallel and starves the box. Verify your actual deliverable
standalone (via its own workflow), then skip with an evidence-based reason.
