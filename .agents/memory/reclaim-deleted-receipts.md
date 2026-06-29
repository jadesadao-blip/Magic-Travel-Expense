---
name: Reclaim leaked receipts guard ordering
description: Why the soft-deleted-expense receipt backfill must delete attachment rows before the reference check
---
The receipt-leak backfill (reclaimDeletedReceipts.ts, wired post-listen in api-server index.ts) reuses the freeDetachedReceipts guard from routes/external.ts: spare an object if any attachment row still references it, else free it.

**Rule:** delete the leaked attachment rows (those joined to a soft-deleted expense, deletedAt IS NOT NULL) BEFORE running the reference check.

**Why:** the guard counts ANY attachmentsTable row for the url. If the soft-deleted-expense rows are still present, the guard sees them and spares every object — freeing nothing. Deleting them first means only surviving (non-deleted) expenses can pin an object, so the spare/free decision is correct. This mirrors the live DELETE route, which also deletes the rows first then calls freeDetachedReceipts.

**How to apply:** any future "free orphaned storage" pass that reuses this reference-count guard must first remove the rows that are themselves the leak, or it will no-op. Idempotency follows naturally: once rows are gone the join returns nothing.
