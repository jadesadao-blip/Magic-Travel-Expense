---
name: e2e specs must use canonical departments
description: Server 422s any department not in the shared canonical list; specs can no longer seed timestamped free-text departments.
---

**Rule:** PATCH /me (and admin user routes) validate `department` against the canonical shared list (`DEPARTMENTS` in `@workspace/external`) plus the external marker; anything else gets 422 "department must be one of the known departments". E2e specs that need distinct owner departments must pick two different canonical values (e.g. "Budgeting" vs "Digital studio"), capture the user's original department first, and restore it in `finally`.

**Why:** `trip-list-dept-filter.spec.ts` seeded `Dept-Finance-${ts}` and broke deterministically when server-side department validation landed.

**How to apply:** Assertions should reference only the seeded trip cards so other users sharing the canonical department can't break visibility checks.
