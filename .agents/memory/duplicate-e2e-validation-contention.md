---
name: Duplicate e2e validation contention
description: Why a spec-specific Playwright validation command must not coexist with the full e2e suite command
---

Rule: never register a separate validation command that runs a Playwright spec already covered by the full `e2e-expense-tracker` suite command.

**Why:** All validation commands in a run execute concurrently. Two Playwright fleets (full suite + single-spec command) hammer the same dev web/API workflows at once; CPU starvation makes pages render slower than the 20s locator timeouts, so *every* test in the single-spec run fails with "element(s) not found" even though the spec passes standalone.

**How to apply:** For one-off verification of a new spec, run it via a temporary validation command, then `clearValidationCommand` before `mark_task_complete`. The spec gets permanent coverage automatically because `test:e2e` picks up all `e2e/*.spec.ts`.
