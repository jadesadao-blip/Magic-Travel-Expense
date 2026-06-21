---
name: Per-diem days vs accommodation nights
description: Trip duration is counted two different ways in the budget plan; keep them decoupled.
---

Trip duration is counted **two different ways** in the budget plan, and they must stay decoupled:

- **Per-diem (ອັດຕາກິນ) + trip-duration display** = **inclusive days** (07/06→09/06 = 3 days).
- **Accommodation (ຫ້ອງພັກ) room cost** = **hotel nights** = inclusive days − 1 (07/06→09/06 = 2 nights).

**Why:** a 3-day trip has only 2 hotel nights. A global "inclusive day count" fix silently overcharged accommodation by one night until the two counts were split into separate helpers.

**How to apply:** any code multiplying a rate by trip length must choose deliberately — meals/allowances use the inclusive day count, lodging uses nights.

## 70% president rule (overseas)
When an L8 president is on an overseas trip, every FEMALE participant's per-diem ×0.70.

**Why:** female detection failed in production because participant gender was often UNSPECIFIED or not carried through the data pipeline, so the reduction silently never applied.

**How to apply:** the durable fix is a real gender data pipeline — gender must flow DB → users-list API → participant mapping → edit-mode restore. A courtesy-title (Ms/Mrs/Miss) name heuristic exists only as a fallback for genuinely UNSPECIFIED records, not as the primary signal. Accommodation gender grouping (L1–L6 shared rooms) depends on the same pipeline.

## External / consultant participants (ແຂກພາຍນອກ / ທີ່ປຶກສາ)
A guest has `userId == null` and carries its own `isExternalGuest` + `perDiemRate` + `levelNumber` on the participant record (no employee row). These three fields must persist save→reload: they live on the TripParticipant type (lib/db), openapi.yaml, both generated api-zod + api-client-react, and serializeTrip — and must be sent in BOTH the create and update payloads from new.tsx.

Per-diem behaviour depends on whether the guest picked a level-equivalent:
- **Level chosen** (`levelNumber != null && rate > 0`): auto-calc rate × days like an employee, but **never** the 70% president rule and never gender reduction. Mirrored server-side in perDiemExpenseGenerator + perDiemGenerator (which previously skipped `userId == null` entirely).
- **No level**: stays a manually editable row (no auto-calc/lock), and the typed amount/currency must survive the auto-calc effect re-running.

**Server idempotency:** perDiemGenerator keys records by userId; guests all share `null`, so the key must fall back to `name:${userName}` or multiple guests collide on one row.

## Zero rates
An employee whose resolved daily meal rate is **0** (e.g. the level's meal rate was deleted) must be **skipped** (no per-diem line emitted), NOT rendered as a 0.00 row. **Why:** a 0-allocation per-diem category line makes budgetOverage treat it as 100% over and falsely flags the whole trip over-budget. The fix is plan-side (don't create the line); leave budgetOverage's 0-alloc→100% logic alone.
