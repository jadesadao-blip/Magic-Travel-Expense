---
name: External plan sharing
description: How external (ບຸກຄົນພາຍນອກ) plans are shared and the access-control conventions to preserve.
---

External plans are shared by reusing `trip_collaborators` (no schema change). The
stored `role` (OWNER/EDITOR/VIEWER) is the source of truth; the external/share API
speaks `OWNER/EDIT/VIEW` and translates via `roleToPermission`/`permissionToRole`
in `lib/tripPermissions`. Detail/list responses carry `permission` + `isOwner`.

**Access-control conventions (keep consistent across all share + mutation routes):**
- `loadAccessibleTrip(tripId,userId)` resolves owner OR collaborator; owner falls
  back to OWNER even with no collaborator row (legacy trips).
- No-access => **404, never 403** (don't leak plan existence). VIEW-but-no-edit on a
  mutation => 403. Share management (add/patch/delete) => OWNER-only (403 otherwise).
- A share endpoint that loads an existing row MUST 404 when the row is missing —
  PATCH and DELETE must behave identically here (a no-op delete returning success is
  a bug the architect flags).
- LIST `/external/trips` intentionally drops `requireExternal` so employee
  collaborators can read shared external plans, but still filters to plans whose
  **owner** has `department === EXTERNAL_DEPT`. CREATE stays external-only.

**Why:** sharing must not leak existence, must not let non-owners manage sharing, and
must not let employee-collaborators accidentally lose access — while existing
owner-only external flows keep working unchanged.

**UI gating:** web + mobile gate edit controls on `permission !== "VIEW"` and share
management on `isOwner`. Employees reach a shared plan via the external Activities
view (web route `/external/trips/:id` added to EmployeeRoutes).
