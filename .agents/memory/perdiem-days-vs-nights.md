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

## External participants
External/non-employee participants (no employee level) have a **manually editable** per-diem row: no auto-calc, no lock, no 70% rule, and their typed amount/currency must survive the auto-calc effect re-running on participant/date changes.

## Zero rates
Employee per-diem rows must always render an explicit amount (0.00 when reference data is missing/loading), never a blank field — a blank row reads as forgotten rather than as a deliberate zero.
