---
name: Clerk instance mismatch via stale .env.local (mobile)
description: Why mobile sign-in fails with a generic "check API connection" error and how the dev-domain/Clerk keys are kept fresh.
---

# Mobile "check API connection" = Clerk instance mismatch

Symptom: in the Expo app, BOTH the DEV role quick-login buttons AND email/password
sign-in fail with the opaque error "Login failed — check API connection"
(ເຂົ້າສູ່ລະບົບບໍ່ສຳເລັດ — ກວດສອບການເຊື່ອມຕໍ່ API). The API is actually reachable
(the dev ticket endpoint returns 200); the failure is Clerk rejecting the ticket
with "This ticket is invalid" inside `client.signIn.create({strategy:"ticket"})`,
which the catch block reports as the generic API-connection message.

Root cause: the publishable key baked into the mobile bundle pointed at a
DIFFERENT Clerk instance than the one the API server mints tickets with / stores
users under. The api-server derives its instance from `CLERK_SECRET_KEY` (the
live Replit-managed instance, e.g. `expert-zebra-93.clerk.accounts.dev`), but the
mobile bundle used a stale `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` from a hand-written
`.env.local` (e.g. `hip-gar-3.clerk.accounts.dev`). A ticket minted by instance A
is invalid for a client on instance B. Password sign-in fails the same way: the
seeded users live in the current instance, the app talks to the old one.

**Why:** Replit-managed Clerk instance (and the dev domain) can change between
runs, but `.env.local` is committed/persisted and silently overrides the shell
exports, so it goes stale and pins the wrong instance.

**How to apply:** `artifacts/expense-tracker-mobile/scripts/start.sh` now
regenerates `.env.local` from the live env on every start (writes
`EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=$CLERK_PUBLISHABLE_KEY` and
`EXPO_PUBLIC_DOMAIN=$REPLIT_DEV_DOMAIN`, guarded on a non-empty key). If mobile
auth breaks after an env change, decode the bundle's publishable key
(`base64 -d` of the segment after `pk_test_`) and confirm the instance host
matches the one `CLERK_SECRET_KEY` belongs to. Do NOT hand-pin a publishable key
in `.env.local` — it will drift. `.env.local` must still exist (e2e needs it),
which is why start.sh rewrites rather than deletes it.
