---
name: External plan cash breakdown invariant
description: Rules for external trips' per-currency cashAmounts vs legacy totalCash
---

# External plan cash breakdown

- External trips store an optional per-currency cash breakdown (`cash_amounts` jsonb) alongside the legacy kip `totalCash` column.
- **Invariant:** whenever `cashAmounts` is non-null, `totalCash` must be freshly derivable from `cashAmounts` + the trip's effective exchange rates (LAK = 1). The server (not clients) derives and stores the kip total.
- **Why:** the two columns must never drift; a stale kip total silently corrupts budget displays.
- **How to apply:**
  - POST/PATCH with `cashAmounts` → server derives `totalCash`; 422 if any non-LAK entry lacks a positive rate.
  - PATCH with legacy `totalCash` (mobile still sends this) → breakdown is CLEARED so a stale one is never shown.
  - PATCH with only `exchangeRates` while a breakdown is stored → server re-derives `totalCash`; 422 if the new table strands a breakdown currency (never keep a stale total).
- Web create form keys typed cash by currency code; switching the base currency migrates the typed base value to the new base key (visible field keeps its text).
- Expense currency picker (web ExternalExpenseModal): options = base + LAK + rated currencies (+ saved currency in edit mode); picker only when >1 option, else plain text label — the "exactly 7 items" external form contract treats both as item 6.
- **E2e mock hygiene:** route-mock POST/PATCH handlers for external trips must NOT leniently accept the legacy `totalCash` key alongside `cashAmounts` — that leniency hid a stale-contract assertion. Mirror the current client contract strictly (derive kip from `cashAmounts` only) and assert `not.toHaveProperty("totalCash")` on create bodies. Detail-response mocks may still return `totalCash` (server does), but a modern create must echo `cashAmounts` back.
