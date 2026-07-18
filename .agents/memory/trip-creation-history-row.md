---
name: Trip creation history row
description: Initial trip_status_history row convention and PDF Lao status labels
---
Every trip creation path (employee POST /api/trips and external POST /api/external/trips) inserts an initial trip_status_history row with **fromStatus === toStatus** (the starting status) and the creator as changedBy.

**Why:** the PDF "ປະຫວັດສະຖານະ" section was empty for trips created directly as ACTIVE; users expect a "created as X" line.

**How to apply:**
- fromStatus === toStatus is the creation-row convention; renderers show it as "ສ້າງແຜນ (<Lao label>)" not "X -> X".
- PDF Status History maps status codes to Lao via STATUS_LAO in reportPdf.ts (mirrors web TRIP_STATUS_CONFIG labels). Legacy trips with zero history rows get a synthesized creation line from trip.createdAt + ownerName + current status — never render "ບໍ່ມີປະຫວັດສະຖານະ".
- Any new trip-creation path must insert this row; stateful test db mocks need tripStatusHistoryTable registered as a real table (store entry + makeTable) or the route 500s.
- create-trip.test insert order is now: #1 trip, #2 history, #3 collaborator, #4 categories.
- Legacy trips are healed by `scripts/src/backfill-trip-creation-history.ts` (idempotent: only trips with ZERO history rows; status=trip.status, changedBy=owner, createdAt=trip.createdAt). Wired into seed-all.ts Step 10 so every publish backfills prod; dev already backfilled (Jul 2026).
