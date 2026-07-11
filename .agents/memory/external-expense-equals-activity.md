---
name: External expense form = activity
description: External record-expense is the same act as recording an activity; the bare-minimum external form and the planBaseline fallback that must stay in web+mobile parity.
---

For EXTERNAL (EXTERNAL_DEPT) users, **recording an activity and recording an
expense are the same action**, so the external record-expense form is stripped to
the bare minimum. Employee expense forms are unrelated and must NOT be touched.

External record-expense form is EXACTLY 7 items in order: (1) photo/file upload
(up to 5, with auto-scan of the first attachment: scan fills amount/currency/
date, Type from the scanner's `suggestedType` key, Description from
`description ?? merchant` — never clobbering user input); (2) Day; (3) Time
slot; (4) Type chips; (5) Description; (6) Amount; (7) Save. Currency defaults
to the trip's base currency and offers a small picker limited to the trip's
**effective rates** (base + LAK + currencies with a derivable rate, incl. rates
derived from cash exchanges) — still NO manual-rate field; the rate is applied
silently from the effective rate map. There is NO activity dropdown, NO
with/without-bill toggle, NO separate remark field, and NO separate calendar
date field — the date is derived from the selected Day number
(`addDaysISO(tripStart, day-1)`). NOTE (mobile unit tests): the Type input
renders the **localized label** for a type key, so assertions must expect the
Lao label, not the key.

## Auto-scan prefill (web+mobile parity)

The FIRST attached image triggers an automatic OCR scan (no button) that
prefills Type/Description/Amount/date — but ONLY into fields that are still
empty. **Never overwrite a user-typed value, and in edit mode the saved/seeded
amount counts as a user value** (guards use the functional setState form:
`setX(prev => prev === "" ? scanned : prev)`). A scanned currency is adopted
only if it is LAK or has a configured trip rate (both platforms) — otherwise
it is ignored to avoid the corrupt 1:1 fallback. Mobile gallery uploads pass
doScan=false (never scan); scan fires only when the attachment list was empty
before the upload (`wasEmpty`). In-form thumbnails are tappable to open a
full-size preview; expense detail images open in the viewer too.

Type chips: "Food" and "Drinks" are merged into one "Food & Drinks" chip
(key `food`); legacy stored key `drinks` is aliased to it at display time.
End date must be >= start date for external plans: validated client-side
(web+mobile) AND server-side (422).

**Field→column mapping (non-obvious):** the "Type" chip writes `category`; the
"Description" text writes `remark`. The create payload sends `activityId: null`
and `remark: <description or null>` (NOT always null). The server maps
`category`→description column and `remark`→remark column.

**Missing-rate guard:** because there is no manual-rate field to recover, if the
trip currency has no configured rate the form BLOCKS save (a warning) rather than
silently storing a corrupt 1:1 conversion — enforced on init AND on live
rate-map changes while the modal is open. LAK is always rate 1.

The external trip DETAIL page has NO inline "add activity" block — only existing
activities can be edited/deleted; recording an expense IS the activity.

**Why:** external users think in "what happened today", not in planned activities
vs. actual expenses; forcing activity selection / remarks / re-picking currency
each time was pure friction.

## planBaseline fallback (must stay web+mobile parity)

The external Summary "Plan" figure falls back to `trip.totalCash` when
`summary.plannedTotal` is 0 (no planned activities). Rule:

    planBaseline = plannedTotal > 0 ? plannedTotal
                 : (totalCash != null && totalCash > 0) ? totalCash : 0

`remaining`, `overallPct`, `overallOver`, and the budget-bar visibility gate all
use `planBaseline`, NOT `plannedTotal`. **Why:** since expenses no longer imply
planned activity budgets, plannedTotal is usually 0; without the fallback the plan
shows ₭0 and remaining goes negative immediately.

**How to apply:** this logic exists on BOTH `expense-tracker/src/pages/external/detail.tsx`
(web) and `expense-tracker-mobile/app/(home)/external/[id].tsx` (mobile). A change
to one must be mirrored in the other — the architect flags divergence.

**Currency picker parity note:** the mobile ExternalExpenseSheet picker now matches web — base + LAK + rated currencies only (plus the saved currency in edit mode). Unrated currencies are unreachable via the picker in create mode, so no-rate warning tests must drive the scenario through an unrated BASE currency chip (base is always offered) or edit mode; the sheet also seeds the no-rate warning on open when the base currency itself has no configured rate.
