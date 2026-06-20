---
name: Mobile e2e domain is the web app (UNLESS you use Metro directly)
description: REPLIT_EXPO_DEV_DOMAIN resolves to the Vite web app by default; real-mobile e2e specs must navigate to localhost:METRO_PORT directly (not the expo subdomain).
---

## Testing the REAL Expo app: navigate Metro directly

To test the ACTUAL Expo mobile app (not the web app) in a mobile e2e spec:

1. **Get the Metro port** from `process.env.METRO_PORT` (set in `artifacts/expense-tracker-mobile/.env.local`, loaded by `playwright.config.ts`). Default 8082 locally.
2. Create a browser context WITHOUT baseURL (or with `ignoreHTTPSErrors: true`).
3. Install `installExpoMetroProxy(page)` — handles CORS for API calls from Metro → pike.replit.dev.
4. Sign in directly at Metro: `signInAs(page, email, `http://localhost:${METRO_PORT}/sign-in`)`.
5. Navigate to Metro routes: `page.goto(`http://localhost:${METRO_PORT}/trip/summary?tripId=…`)`.

**Why:** `*.expo.pike.replit.dev` (REPLIT_EXPO_DEV_DOMAIN) maps to the Vite web app, NOT Metro. Using the expo subdomain as `baseURL` in `browser.newContext()` causes `ERR_FAILED` because Chrome can't route that domain through `page.route` for the initial navigation. Using Metro's localhost directly bypasses the subdomain issue entirely. Clerk sessions established on localhost:METRO_PORT are valid there; API calls from Metro go to `pike.replit.dev/api/…` which the proxy handles with CORS headers.

**How to apply:** Any spec testing Expo-specific routes (`/trip/:id`, `/trip/summary?tripId=…`, etc.) must use this direct-Metro pattern. Do NOT set `baseURL: EXPO_ORIGIN` in `browser.newContext()`.

## The default (no proxy) rule

Specs testing the WEB APP (not Expo): navigate to REPLIT_DEV_DOMAIN (pike.replit.dev). No Metro proxy needed. These tests use relative URLs with the config baseURL.

| Aspect | Web app (correct for web e2e) | Expo app (use Metro directly) |
|---|---|---|
| Trip detail route | `/trips/${tripId}` | `METRO_ORIGIN/trip/${tripId}` |
| Edit modal | `EditExpenseModal` | `AddExpenseSheet` |
| Edit modal title | `ແກ້ໄຂລາຍຈ່າຍ` | `ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ` |
| Description input | `data-testid="input-description"` | `placeholder="ຄ່າໃຊ້ຈ່າຍ"` |
| Amount input | `data-testid="input-amount"` | `placeholder="0.00"` |
| Save button | `data-testid="button-save-expense"` | `getByText("ບັນທຶກ")` |

## .env.local setup

`artifacts/expense-tracker-mobile/.env.local` (gitignored) is loaded by `playwright.config.ts` using `fs.readFileSync`. It must contain:
```
METRO_PORT=<port Metro is listening on — check expo workflow logs for "Web is waiting on http://localhost:XXXX">
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=<value of CLERK_PUBLISHABLE_KEY>
EXPO_PUBLIC_DOMAIN=<value of REPLIT_DEV_DOMAIN>
```

**Why:** Metro uses the PORT env var assigned by Replit (e.g., 8099). The test runner doesn't inherit the workflow's PORT. `playwright.config.ts` loads `.env.local` before Playwright reads `process.env.METRO_PORT`.

## API seeding

Seed node-side with global `fetch` (+ Clerk backend ticket token). NEVER seed via `page.evaluate` on the Metro page — that requires same-origin API calls, and Metro is at localhost while the API is at pike.replit.dev (cross-origin).

```ts
// Node-side seeding works: no CORS restriction
const res = await fetch(`${API_ORIGIN}/api/trips`, {
  headers: { Authorization: `Bearer ${token}` },
  ...
});
```
