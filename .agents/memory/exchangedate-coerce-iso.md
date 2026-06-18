---
name: date-only columns coerced to full ISO by api-zod
description: zod.coerce.date() on a drizzle date-mode-string column serializes back as full ISO timestamp, breaking web clients that concat "+T00:00:00".
---

## The trap

A drizzle `date(col, { mode: "string" })` column returns a date-only string (`"2026-06-18"`). But the api-zod response schema types that field as `zod.coerce.date()`, so the route's `Response.parse(...)` coerces it to a JS `Date`. `res.json()` then serializes it back as a **full ISO timestamp** (`"2026-06-18T00:00:00.000Z"`), NOT the date-only string the column held.

**Why it bites:** web/mobile clients that assume the API returns a bare date and do `new Date(value + "T00:00:00")` produce `"2026-06-18T00:00:00.000ZT00:00:00"` → `Invalid time value` → render throw. In the web app this crashed `ExchangeLogEntry` (exchangeDate), which the top-level ErrorBoundary caught, unmounting the whole `ExchangeLogCard` subtree including `BalanceSummaryCard`.

## How to apply

- Any client date-parse on an API field that *might* be date-only OR full-ISO must guard: `value.includes("T") ? value : value + "T00:00:00"` (the pattern already used in `detail.tsx`). Don't blindly concat `"T00:00:00"`.
- When the web detail page renders blank/black for a CLEARED trip with exchange logs, suspect this — capture the ErrorBoundary's third console.error arg (componentStack) to pinpoint the throwing component.
