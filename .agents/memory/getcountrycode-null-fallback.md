---
name: getCountryCode null fallback
description: Why getCountryCode returns null for unknown destinations and how per-diem/trip-code callers must treat it
---

# getCountryCode returns null for unknown/domestic destinations

`getCountryCode(destination)` (artifacts/api-server/src/constants/destinations.ts)
returns the overseas country code for a recognised destination, else **null**.

**Why:** It used to fall back to `destination.slice(0,2).toUpperCase()`, which
could silently collide a domestic Lao destination with a real overseas country
code (e.g. "Thakhek" → "TH" = Thailand), making the per-diem generator pay USD
overseas per-diem instead of LAK level rates. Null can never match an
`overseas_allowances.country_code`.

**How to apply:**
- Overseas-lookup callers (perDiemExpenseGenerator, perDiemGenerator,
  reportModel, routes/trips, routes/allowances) already guard `if (countryCode)`
  / `countryCode ? query : Promise.resolve([])` — null ⇒ overseas query skipped
  ⇒ domestic treatment. Keep that guard.
- Callers that need a concrete code (tripCode.ts generateTripCode) must supply
  their own domestic default: `getCountryCode(d) ?? "LA"`. The web preview
  `getCountryCodePreview` (expense-tracker) mirrors this with `?? "LA"`.
- Queue-based generator tests that do NOT mock destinations: a domestic
  destination means **no overseas DB query runs**, so do not leave an empty
  overseas slot in the select queue. Overseas tests must use a recognised
  destination string ("Thailand", "Vietnam") so getCountryCode is truthy.
