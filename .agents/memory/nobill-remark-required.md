---
name: No-bill expense requires a remark
description: "no bill" mode expenses must carry a non-empty remark; enforced on both client and server
---

# No-bill mode requires a remark (client + server parity)

When an expense is created in "no bill" mode (`isNoBill: true`, the `tab-nobill`
tab in `ExpenseEntryModal`), a non-empty `remark` is REQUIRED.

**Why:** no-bill spend has no receipt attachment, so the remark is the only
justification on record. Allowing a blank remark lets unjustified no-bill spend
through.

**How to apply:**
- Client: `ExpenseEntryModal.handleSubmit` hard-blocks (toast + early return) when
  `mode === "nobill" && !remark.trim()`. The remark label/placeholder also switch
  to a required hint in no-bill mode. Keep these in lockstep — a missing client
  guard makes the create mutation fire unconditionally (this was a real bug).
- Server: `expenses.ts` create AND patch routes already return 422 if a no-bill
  expense has a blank remark. Server is the source of truth; the client guard is
  UX parity, not the only line of defence.
