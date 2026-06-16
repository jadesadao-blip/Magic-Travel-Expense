---
name: Clerk re-login PENDING bug
description: Why getOrCreateAppUser must use case-insensitive email linking without a __provisioned_ guard
---

## The rule
The email-based fallback in `getOrCreateAppUser` (auth.ts) must:
1. Use `LOWER()` SQL comparison — never `eq()` — for case-insensitive matching
2. Link **any** existing user found by email, not only rows whose `clerkUserId` starts with `__provisioned_`
3. Only update session fields (`clerkUserId`, `fullName`, `phone`) — never touch `status`, `role`, or any other approval field

## Why
The old code had `if (provisioned && provisioned.clerkUserId.startsWith("__provisioned_"))`.
This caused two failure paths:
- **Case mismatch**: Clerk may return `John@Gmail.com`; admin-created rows store `john@gmail.com`. `eq()` is case-sensitive in PostgreSQL, so the lookup returned nothing → fell through to INSERT → new PENDING row.
- **Real clerkUserId in DB**: If the user already had a real clerkUserId (not `__provisioned_`) but for any reason wasn't found by the primary lookup (e.g., account recreation), the guard was FALSE → INSERT → new PENDING row.

## How to apply
- In `getOrCreateAppUser`: `sql\`LOWER(${usersTable.email}) = ${email}\`` where `email` is already lowercased.
- Normalise Clerk-provided email to lowercase immediately: `email?.trim().toLowerCase()`.
- In admin user creation (`users.ts`): use `ilike(usersTable.email, email.trim())` for duplicate check so mixed-case legacy rows are caught.
- The SET clause on update must remain `{ clerkUserId, fullName, phone }` — no `status`, no `role`.
