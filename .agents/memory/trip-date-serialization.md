---
name: Trip date payload serialization
description: Trip start/end dates must be sent as plain YYYY-MM-DD strings, never local-midnight toISOString
---

**Rule:** Web/mobile trip create & update payloads send `startDate`/`endDate` as plain `YYYY-MM-DD` strings. Never serialize via `parseLocalDate(d).toISOString()`.

**Why:** Local midnight in Laos (UTC+7) converts to the PREVIOUS day in UTC; the server's `toDateOnly()` slices the first 10 chars, so the stored date was one day earlier than picked — a +1-day edit saved back the original date and looked like "save doesn't update the date". Server zod accepts date-only (`zod.coerce.date()` / string), `toDateOnly` handles it.

**How to apply:** Any new date field flowing to the API should stay a date-only string end-to-end. Guarded by `new.form-date-payload.test.tsx` (exact date-only assertions, TZ-independent).

Related edit-prefill rule: never coerce a stored trip categoryName absent from the master list to `categoryNames[0]` — keep it and offer it as an extra select option (same pattern as legacy destinations), or plan edits silently re-bucket rows and users must re-enter data.
