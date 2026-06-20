---
name: create-trip test db mock needs select chain
description: The create-trip unit test db mock must cover select().from().where().orderBy() for POST /api/trips to return inserted categories.
---

## Rule
`POST /api/trips` calls `db.select().from(budgetCategoriesTable).where(...).orderBy(...)` after inserting categories. The unit-test db mock must expose a `select` chain returning the categories that were tracked via `state.insertedCategoryValues`, with synthetic `id` fields added (DB auto-assigns IDs, but the mock insert has no returning).

The `serializeCategory` mock must return all fields that `GetTripResponse.parse()` validates: `id`, `tripId`, `categoryName`, `subItem`, `currency`, `allocatedAmount`, `allocatedAmountLak`, `spentAmount`, `remaining`. Omitting `subItem`, `currency`, or `allocatedAmountLak` causes Zod to throw a 500.

**Why:** The route queries inserted categories separately to include them in the 201 response; `budgetByTrips` is still the authoritative source for `totalBudget`. Adding a `select` mock that returns the insert-tracked rows (with synthetic ids) and matching all Zod schema fields fixes all create-trip tests.
