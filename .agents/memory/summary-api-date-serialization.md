---
name: Summary API date serialization
description: drizzle-orm returns Date objects for timestamp columns; Zod schemas expecting strings will throw; must .toISOString() before parse().
---

## Rule
When building a response object to pass to `ZodSchema.parse()`, any date/timestamp field coming from drizzle-orm must be explicitly converted to an ISO string first.

**Why:** drizzle-orm returns JavaScript `Date` objects for `timestamp` and `date` columns. If the Zod schema declares those fields as `z.string()`, Zod throws `ZodError: Expected string, received date` and Express sends a 500 with a null body.

**How to apply:** In the `advanceCashRecords` mapping inside `GET /trips/:tripId/summary` (and any similar DB → Zod serialization), do:
```ts
givenAt: record.givenAt instanceof Date ? record.givenAt.toISOString() : String(record.givenAt),
createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : String(record.createdAt),
```
Apply the same pattern to any other timestamp column that a Zod schema expects as a string.

**Relevant file:** `artifacts/api-server/src/routes/trips.ts` (advanceCashRecords mapping, near the `GetTripSummaryResponse.parse(...)` call)
