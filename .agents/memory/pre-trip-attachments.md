---
name: Pre-trip category attachments
description: How flight/accommodation/visa supporting-doc uploads on plan creation are captured and linked to the auto-generated "already paid" expense.
---

# Pre-trip category attachments (flight / accommodation / visa)

Plan-creation lets flight (ຄ່າປີ້ຍົນໄປ-ກັບ), accommodation (ຄ່າທີ່ພັກ) and visa (ຄ່າວີຊາ)
category blocks carry supporting documents, because those costs are paid before travel
and become locked auto-generated pre-trip expenses.

**Data flow (create-only):**
- UI: attachments are captured at the **block level** (one upload zone per pre-trip block,
  gated by an `isPreTripCategory` prop), NOT per sub-item row.
- Payload: the block's attachments are carried on the block's **first emitted budget row**
  (`rows[0].attachments`) when flattening blocks → category rows.
- Server: category insert uses `INSERT ... RETURNING {id}`; the returned ids line up with
  the input categories **by index** (Postgres/drizzle preserve VALUES order in one insert).
  A `preTripAttachmentPlan` maps each budget row id → its attachments.
- `linkPreTripAttachments(tripId, plan)` runs AFTER `generatePreTripExpenses`: each generated
  pre-trip expense carries its budget row id as `categoryId`, so attachments are joined to the
  expense by `categoryId` and inserted into `attachmentsTable`.

**Why:** the pre-trip generator creates one expense per pre-trip budget row (categoryId = row id),
so linking by categoryId is the reliable join. Block-level capture matches the task wording
("category blocks let the user attach") while still binding to a concrete expense row.

**How to apply:**
- Scope is **create-only**. PUT/edit and the DRAFT→ACTIVE transition regenerate pre-trip
  expenses but do NOT re-link attachments — don't extend to PATCH without design approval.
- Backing check mirrors the expense route: `getObjectEntityFile` + `ObjectNotFoundError`
  filtering drops never-completed uploads before persisting (no dangling attachment rows).
- BudgetCategoryBlock now calls `useRequestUploadUrl`; any test rendering it (or new.tsx) via a
  full-object `vi.mock("@workspace/api-client-react")` must include `useRequestUploadUrl`
  (async mocks that spread `...actual` already have it).
