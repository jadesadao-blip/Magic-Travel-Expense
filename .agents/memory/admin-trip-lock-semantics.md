---
name: ADMIN vs SUPER_ADMIN trip mutation gating
description: Two-axis authz (ownership vs lock) for ADMIN/SUPER_ADMIN mutating trips they don't own
---

Trip mutations (expenses, exchange logs, budget plans/categories) gate on TWO
independent axes — keep them separate, never collapse into one check:

1. **Ownership axis** — `canManageAllTrips(user)` (ADMIN + SUPER_ADMIN) bypasses
   the owner/recorder requirement.
2. **Lock axis** — trip status SUBMITTED/APPROVED/CLEARED is locked. Only
   `isSuperAdmin(user)` bypasses the lock. ADMIN is still blocked on a locked trip.

**Why:** ADMIN is meant to help manage any trip, but financial integrity means a
SUBMITTED/APPROVED/CLEARED trip is frozen for everyone except SUPER_ADMIN. A single
combined check leaks one bypass into the other (the original bug: expense DELETE and
exchange-log mutations let ADMIN through the lock).

**How to apply:** structure route handlers as ownership-gate THEN lock-gate, e.g.
`if (!statusOk && !isSuperAdmin(user)) return 403`. Mirror on the frontend: pass a
`canBypassLock={isSuperAdmin}` prop so SUPER_ADMIN (not ADMIN) sees edit controls on
locked trips. Note exchange-log status restrictions return 400 (not 403) — different
status-code contract from the ownership 403s.
