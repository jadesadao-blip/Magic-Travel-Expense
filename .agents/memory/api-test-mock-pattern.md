---
name: API test mock pattern for expense-tracker routes
description: Every api-server test file needs tripPermissions mock + full table set in @workspace/db mock; routes chain multiple leftJoins that mocks must support.
---

# API test mock pattern — expense-tracker routes

## The rule
Any test file for a route in `artifacts/api-server/src/routes/expenses.ts` or
`routes/trips.ts` **must** include two things:

### 1. `vi.mock("../lib/tripPermissions", …)`
```ts
vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    if (state.tripRow && state.tripRow.ownerId === userId) return "OWNER";
    return null;
  },
  canEditExpenses: (role: string | null) => role === "OWNER" || role === "COLLABORATOR",
  canSubmitTrip: () => false,
  canDeleteTrip: (role: string | null) => role === "OWNER",
}));
```
Place it after the `../lib/auth` mock, before the `@workspace/db` mock.

### 2. Full table set in `@workspace/db` mock exports
Minimum required (add any the route actually imports):
```ts
tripCollaboratorsTable: { role: "role", tripId: "tripId", userId: "userId" },
tripTemplatesTable: {},
tripStatusHistoryTable: {},
tripSettlementsTable: {},
advanceCashRecordsTable: {},
perDiemRecordsTable: {},
exchangeLogsTable: {},
exchangeRateCacheTable: {},
employeeLevelsTable: {},
usersTable: {},
exportLogsTable: { id: "id", userId: "userId", exportedAt: "exportedAt",
                   filters: "filters", tripCount: "tripCount", expenseCount: "expenseCount" },
```

**Why:** `getTripRole` in `lib/tripPermissions.ts` queries `tripCollaboratorsTable`.
If the table is undefined in the mock, drizzle's `.select({role: table.role})` throws
a TypeError → route catches it → returns 500 instead of the expected status.

## leftJoin chain depth
- **list-expenses route**: chains `.leftJoin(budgetCategories).leftJoin(recorderAlias).where().orderBy()`
  — mock must handle a second `.leftJoin()` call inside the first leftJoin return.
- **trips-list route**: chains `.innerJoin(users).leftJoin(tripCollaborators).where()`
  — mock must expose `.leftJoin()` inside the innerJoin return.

## EMPLOYEE scope change
The trips-list route no longer adds `eq(ownerId, userId)` for EMPLOYEE users.
Instead it adds `isNotNull(tripCollaboratorsTable.role)` via a LEFT JOIN filter.
Tests checking EMPLOYEE scope must assert `isNotNull` condition, not `eq(ownerId)`.
Add `isNotNull: (col) => ({ __op: "isNotNull", col })` to the drizzle-orm mock.
