---
name: Signup PENDING e2e activation pattern
description: Any e2e spec that provisions a fresh signup must admin-activate it; PATCH /me no longer auto-activates.
---

Self-signups stay PENDING after onboarding until an admin approves them — `PATCH /me` completing the profile does NOT activate the account.

**Why:** The auto-activation behavior was removed (July 2026, admin-approval flow). Specs written before that (mobile onboarding-gate, web fab-no-trips) silently broke: the page under test sits on the PendingApprovalGate ("ລໍຖ້າການອະນຸມັດ") and every later locator times out.

**How to apply:** Any spec that creates or resets a fresh-signup user must, after the profile PATCH:
1. `GET /me` from the user's own session to discover the DB id (the admin list hides `@example.com` accounts).
2. Flip status via `PATCH /api/admin/users/:id/status {status:"ACTIVE"}` from a separate admin session (saved storageState for `magic.admin@example.com` / signInAs backend-ticket path).
Reference implementations: web `signup-onboarding-pending.spec.ts` and `fab-no-trips.spec.ts`; mobile `onboarding-gate.spec.ts`.

If a full-suite run shows a spec stuck on a PENDING-gate accessibility snapshot, suspect this staleness class before debugging the feature.
