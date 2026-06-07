---
name: Clerk e2e auth (needs_client_trust)
description: Why front-end Clerk password sign-in can't be driven in headless e2e, and the backend-ticket workaround.
---

# Clerk programmatic sign-in for e2e tests

Driving Clerk's **front-end** sign-in (`signIn.create({ identifier, password })`,
e.g. via a dev quick-login panel) does **not** work in a headless/automated
browser on this project's Clerk instance: `signIn.create` returns status
**`needs_client_trust`** (Clerk's device/anti-automation protection), so the flow
never reaches `complete` and never establishes a session.

**Clerk's Testing Token does NOT bypass `needs_client_trust`.** Verified: a token
minted by `@clerk/testing`'s `clerkSetup()` for the exact instance, attached to
every FAPI request (both via `setupClerkTestingToken` and via a manual route that
appends `__clerk_testing_token`), still returns `needs_client_trust`. Clerk's own
`clerk.signIn()` helper also fails to establish a session. So `@clerk/testing` is
not useful here — don't reach for it.

**What works — backend sign-in ticket:**
1. Backend (secret key): `GET https://api.clerk.com/v1/users?email_address=<email>`
   → user id, then `POST /v1/sign_in_tokens { user_id }` → `{ token }`.
2. Browser: `Clerk.client.signIn.create({ strategy: "ticket", ticket })` then
   `Clerk.setActive({ session: createdSessionId })` → status `complete`,
   real session, reaches the protected app.

Backend-issued sessions bypass `needs_client_trust`. This mirrors the Replit
testing skill's `testClerkAuth`, which is also fully programmatic (it explicitly
avoids driving Clerk's sign-in UI).

**Why:** the dev-login *panel* itself cannot be exercised by a literal button
click in CI; tests must reproduce the *outcome* (signed-in as role → dashboard)
via the ticket path, and assert the panel's dev-gating separately.

**How to apply:** for any Playwright/e2e coverage of a Clerk-authed flow on this
project, use the backend ticket exchange (needs `CLERK_SECRET_KEY`); seed users
with `pnpm --filter @workspace/scripts run seed-test-users` first.
