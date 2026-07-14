---
name: Metro e2e skip pattern
description: How to make mobile e2e specs skip gracefully when Expo Metro is not running
---

## Pattern

Add to `e2e/helpers.ts`:
```typescript
export async function checkMetroAvailable(): Promise<boolean> {
  // ... tries fetch on localhost:METRO_PORT with 2s timeout
}
```

In each Metro-dependent spec describe block:
```typescript
let metroAvailable = false;
test.describe("...", () => {
  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });
  test.beforeEach(async ({}, testInfo) => {
    testInfo.skip(!metroAvailable, "Expo Metro dev server not running — ...");
  });
  test.beforeAll(async ({ browser }) => { /* existing sign-in */ });
  // ...
});
```

**Why:** Metro-dependent tests navigate to `/trip/:id` (Expo Router). Without Metro the page loads the Vite web app which has no `/trip/:id` route. The guard ensures they skip instead of fail in CI.

**Critical edge case — Metro-specific sign-in beforeAll:**
If the SECOND `beforeAll` (sign-in) navigates to `${METRO_ORIGIN}/sign-in` (as in `daily-breakdown`), the Metro unavailability causes ERR_CONNECTION_REFUSED at the `beforeAll` stage (before `beforeEach` can skip). Solution: add `if (!metroAvailable) return;` at the top of that beforeAll.

**Critical edge case — apiFetch from about:blank:**
Any test body or seed function that calls `apiFetch(page, ...)` (which uses `page.evaluate(() => fetch('/api/...'))`) will throw "Failed to parse URL from /api/trips" when `page` is at `about:blank`. Playwright sets `page` to `about:blank` even when `test.use({ storageState: ... })` is set — the storage state loads at context creation, but no navigation happens automatically.

Fix: add `await page.goto("/", { waitUntil: "domcontentloaded" });` before the FIRST `apiFetch` call in any test body or seeding function. This applies even to PATH B tests (web app) that don't need Metro.

**METRO_PORT auto-discovery (Jul 2026):** playwright.config.ts now probes ports 8081-8099 for a live Metro (`/status` → `packager-status:running`, via `scripts/find-metro-port.js`) when `METRO_PORT` is unset, and writes the result back to `process.env.METRO_PORT` — manual `METRO_PORT=...` is only needed to override. `checkMetroAvailable` also verifies the `/status` body, and `describeMetroOnly` prints a loud `[metro-guard]` warning on skip; with `PLAYWRIGHT_WITH_METRO=true` or `METRO_REQUIRED=1` an unreachable Metro FAILS the suite instead of skipping.
