---
name: Metro e2e sign-in URL
description: The Expo Metro app has no /sign-in route; default signInUrl must be "/" and Playwright needs --disable-gpu flags
---

## Rule
`signInWithTicket()` default `signInUrl` must be `"/"` (landing/index screen), not `"/sign-in"`.
Playwright chromium `launchOptions` must include `args: ["--disable-gpu", "--disable-software-rasterizer", "--disable-dev-shm-usage"]`.

**Why:**
- The Expo app (Task #1297 redesign) has no `/sign-in` route. Sign-in is handled in `index.tsx`. Navigating to `/sign-in` returns "Unmatched Route" → Clerk never loads → 30s timeout.
- On resource-constrained hosts (many parallel processes), Chromium's GPU process crashes with `pthread_create: Resource temporarily unavailable` → `--disable-gpu` prevents this.

**How to apply:**
- If a mobile Metro e2e test times out at `page.waitForFunction(() => window.Clerk?.loaded)`, first check the error-context page snapshot for "Unmatched Route" — that means the signInUrl is wrong.
- The fix lives in `artifacts/expense-tracker-mobile/e2e/session.ts` (default param) and `playwright.config.ts` (launchOptions.args).
- If any future landing-screen redesign moves Clerk init to a different route, update the default accordingly.
