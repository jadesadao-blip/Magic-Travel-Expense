---
name: Mobile external-detail e2e mocks
description: Requirements for Playwright route-mocking the Expo external trip detail screen (/external/[id])
---

Rule: when a mobile e2e spec fakes an external user + trip via `page.route`:

1. The profile endpoint is `**/api/me` — NOT `/api/users/me`. A wrong pattern
   silently never matches, the real (non-external) profile loads, and the
   home layout redirects `/external/*` → tabs, so the spec fails with
   "trip name not visible" over the employee trips list.
2. The GET `/api/external/trips/:id` payload must include
   `summary.currencyTotals: []` — the detail screen maps over it
   unconditionally; omitting it throws into the ErrorBoundary
   ("Something went wrong" screen).
3. Owner-only controls (edit-plan/share/delete) key off `trip.isOwner`;
   `trip.permission === "VIEW"` hides edit controls and shows
   `external-view-only-badge`.
4. Playwright `toBeDisabled()` ignores `aria-disabled="true"` on a plain
   `<div>` (RNW Pressable default); the Pressable needs
   `accessibilityRole="button"` (→ role="button" on web) for the assertion
   to work. Metro in CI mode does NOT hot-reload component edits — restart
   the expo workflow before re-running the spec.

**Why:** hit both failure modes writing `edit-plan-cancel.spec.ts`;
`exchange-rate-dialog.spec.ts` had the stale `/api/users/me` mock plus the
missing role — both fixed, spec green again.

**How to apply:** copy the mock helper from
`artifacts/expense-tracker-mobile/e2e/edit-plan-cancel.spec.ts`, not from
older external-screen specs. Metro port comes from the workflow's PORT env
(8099 here), so run specs with `METRO_PORT=8099`.
