---
name: Female room auto-pairing at plan creation
description: Why accommodation room auto-assignment groups the female bucket by name-heuristic, not strict gender.
---

# Female accommodation room auto-pairing

`autoAssignRooms()` in `artifacts/expense-tracker/src/pages/trips/new.tsx` groups L1–L6
sharers into 3 buckets (males / females / unspecified), max 2 per room.

The female bucket is classified via `isFemaleParticipant(gender, name)` (from
`@workspace/perdiem-rules`), NOT strict `gender === "FEMALE"`.

**Why:** participant `gender` is frequently unset (UNSPECIFIED/null) at plan-creation
time (gender is only enriched server-side at GET /trips/:id — see
trip-participant-enrichment.md). With strict equality, a "Ms" woman with unset gender
fell into the `unspecified` bucket while another explicit-FEMALE woman fell into
`females`, so the two never paired and each got a solo shared room with an empty
roommate dropdown.

**How to apply:** keep the three bucket predicates mutually exclusive —
females = `isFemaleParticipant(...)`, males = `gender === "MALE"`,
unspecified = `!isFemaleParticipant(...) && gender !== "MALE"`. `isFemaleParticipant`
never returns true for explicit MALE, so a Ms-named man is never mis-paired. The
Ms/Mrs/Miss courtesy-title fallback only fires when gender is unset.
