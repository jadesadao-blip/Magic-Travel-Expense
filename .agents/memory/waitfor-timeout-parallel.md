---
name: waitFor timeout under parallel load
description: @testing-library/react waitFor has a 1000ms default; multi-step async chains fail under heavy vitest parallelism unless a larger timeout is passed.
---

## Rule
When a `waitFor` assertion depends on a multi-step async chain (e.g. `mutateAsync → fetch → second mutateAsync`), always pass an explicit `{ timeout: 10000 }` option.

**Why:** `@testing-library/react` `waitFor` defaults to 1000 ms. Under the expense-tracker vitest setup (forks pool, up to 6 workers, 81 test files), worker contention can push a 3-step async chain past that window, causing a spurious timeout even though the code under test is correct. The failure manifests as "Test timed out in 15000ms" at the vitest level (the outer `it` timeout), with the inner `waitFor` silently exhausting its 1s window many times before vitest kills the whole test.

**How to apply:** Whenever a `waitFor` waits for a mock that is only reached after ≥2 awaited operations (upload URL fetch, S3 PUT, AI scan call, etc.), set `{ timeout: 10000 }`. Single-step assertions (e.g. waiting for a `mockRejectedValue` to surface a UI element) are fine with the default.
