---
name: External-user flow testing
description: How to write committed tests for the external (activities-based) trip flow — API stateful-db-mock journey + real-App routing isolation.
---

# External-user flow testing

Two committed test patterns lock in the external (department `ບຸກຄົນພາຍນອກ`) experience.

## API journey test (stateful in-memory db mock)
**Rule:** to test a multi-step router flow (create → record → read) as one connected story,
mock `@workspace/db` with a *stateful* store that interprets the drizzle marker objects, and
mock `drizzle-orm` so its helpers (`eq`/`and`/`isNull`/`inArray`/`asc`/`desc`/`sql`) return
plain `{__t, col, val}` markers the db mock can filter/order/aggregate on.

**How to apply:**
- Put the ENTIRE db builder inside the `vi.mock("@workspace/db", () => {...})` factory — it is
  hoisted above every top-level declaration; only `vi.hoisted(...)` state is reachable from it.
- Mirror `create-trip.test.ts`'s app-eval mocks (pino-http, `../lib/logger`, `@clerk/express`,
  `../lib/auth` → only `requireAuth`+`canSeeAllTrips`, `../lib/tripCode`,
  `../lib/perDiemExpenseGenerator`) so importing the full `../app` doesn't crash at eval.
- `requireAuth` mock sets `req.appUser` from hoisted state; toggle `.department` to flip
  external vs employee (drives the real `requireExternal` 403 gate).
- Tables: give only the columns you filter/order/group on a `{__table,__col}` descriptor; list
  every other table export as `{}` to satisfy `DbMockModule`.
- group-by aggregates are special-cased by table name (activities → sum plannedAmount,
  dailyExpenses → sum amountLak / count).

## Web routing-isolation test (render the REAL App)
**Rule:** `App.tsx`'s `ExternalAwareApp` switches on `user.isExternal`, NOT on the URL — an
external user on `/dashboard` still gets `ExternalRoutes` (which redirects to `/external`).
Test the real routing graph, don't reimplement it.

**How to apply:**
- Mock `@clerk/react` to a signed-in/loaded passthrough: `ClerkProvider`/`ClerkLoaded`/`Show`
  (render children when `when==="signed-in"`), `ClerkLoading`→null, `useClerk`/`useAuth` stubs.
- Partial-mock `@workspace/api-client-react` via `importActual` and override only
  `useGetCurrentUser` + `setAuthTokenGetter` (keeps every other page's named imports resolvable).
- Stub only the leaves you assert on: `AppLayout` (→ `employee-shell` testid), `GlobalAddExpense`,
  `@/pages/dashboard`, `@/pages/external/list`, and `@dev/TestStatusWidget`/`@dev/TestUserPanel`.
  Keep `ExternalLayout` REAL — it carries the `nav-external-trips` testid that detects the shell.
- Set the URL with `window.history.pushState` before `render(<App/>)`; use `findBy*` for the
  redirect to settle.

## Pre-existing external e2e failures (not regressions)
- `external-destination-picker.spec.ts` "faded background flag" asserts `[aria-hidden="true"]` with an svg has count 0 before selection, but a layout element (nav) matches → fails on ORIGINAL code too. Not a watermark bug.
- `external.spec.ts` `openNewForm` navigates to `/external/new`, but the real route is `/external/trips/new` (App.tsx) → redirects to the list, so day-split tests fail. Spec bug, not app bug.
