---
name: waitFor timeout under parallel load
description: @testing-library/react waitFor has a 1000ms default; multi-step async chains fail under heavy vitest parallelism unless a larger timeout is passed.
---

## Rule
When a `waitFor` assertion depends on a multi-step async chain (e.g. `mutateAsync → fetch → second mutateAsync`), always pass an explicit `{ timeout: 10000 }` option.

**Why:** `@testing-library/react` `waitFor` defaults to 1000 ms. Under the expense-tracker vitest setup (forks pool, up to 6 workers, 81 test files), worker contention can push a 3-step async chain past that window, causing a spurious timeout even though the code under test is correct. The failure manifests as "Test timed out in 15000ms" at the vitest level (the outer `it` timeout), with the inner `waitFor` silently exhausting its 1s window many times before vitest kills the whole test.

**How to apply:** Whenever a `waitFor` waits for a mock that is only reached after ≥2 awaited operations (upload URL fetch, S3 PUT, AI scan call, etc.), set `{ timeout: 10000 }`. Single-step assertions (e.g. waiting for a `mockRejectedValue` to surface a UI element) are fine with the default.

**Validation harness is ~2x slower than standalone.** The mark-task-complete validation runs ALL ~12 workflows at once (check-all, both e2e suites, several api-servers), so the expense-tracker suite that takes ~113s standalone takes ~248s under validation. Heavy async tests (per-diem recompute in `new.recompute-effect.test.tsx`, allowances retry in `allowances.error-retry.test.tsx`) that finish ~8s standalone tip past the 15s test / 10s hook limits ONLY under that contention — they pass standalone. Fix is config-level, not per-test: `vitest.config.ts` now sets `testTimeout: 30_000` and `hookTimeout: 30_000` to absorb the slowdown. If validation flags new timeout-only failures in files you didn't touch, suspect contention before logic.
