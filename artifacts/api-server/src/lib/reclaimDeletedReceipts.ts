/**
 * One-off, idempotent backfill that reclaims receipt storage leaked by expenses
 * that were soft-deleted BEFORE the per-delete cleanup fix landed.
 *
 * Background: when an external user deletes an expense the row is only
 * soft-deleted (audit trail). The fix now removes the attachment rows and frees
 * the backing storage objects at delete time, but expenses deleted before that
 * fix kept their attachment rows (and storage objects) intact. The nightly
 * orphan sweep cross-checks objects against the attachments table, so it still
 * sees those objects as "linked" and never reclaims them — the storage stays
 * allocated forever.
 *
 * This pass finds every attachment row whose backing expense is soft-deleted,
 * removes those rows, then frees the storage objects no longer referenced by a
 * surviving (non-deleted) expense — the same guard pattern used by
 * freeDetachedReceipts in routes/external.ts. Deleting the leftover rows first
 * is what makes the reference check meaningful: only live expenses can pin an
 * object afterwards.
 *
 * Idempotent: once the leaked rows are gone a re-run finds nothing and is a
 * harmless no-op. Safe to wire into every boot.
 */

import { eq, inArray, isNotNull } from "drizzle-orm";
import { db, attachmentsTable, dailyExpensesTable } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "./objectStorage";
import { logger } from "./logger";

export interface ReclaimDeletedReceiptsResult {
  /** Storage objects permanently deleted. */
  reclaimed: number;
  /** Objects spared because a non-deleted expense still references them. */
  spared: number;
  /** Objects already gone from storage (nothing to delete). */
  missing: number;
}

export async function reclaimDeletedReceipts(): Promise<ReclaimDeletedReceiptsResult> {
  // 1. Attachment rows whose backing expense has been soft-deleted.
  const leakedRows = await db
    .select({ id: attachmentsTable.id, fileUrl: attachmentsTable.fileUrl })
    .from(attachmentsTable)
    .innerJoin(
      dailyExpensesTable,
      eq(attachmentsTable.expenseId, dailyExpensesTable.id),
    )
    .where(isNotNull(dailyExpensesTable.deletedAt));

  if (leakedRows.length === 0) {
    return { reclaimed: 0, spared: 0, missing: 0 };
  }

  const leakedRowIds = leakedRows.map((r) => r.id);
  const candidateUrls = Array.from(new Set(leakedRows.map((r) => r.fileUrl)));

  // 2. Remove the leaked attachment rows so the reference check below only sees
  // rows belonging to surviving (non-deleted) expenses.
  await db
    .delete(attachmentsTable)
    .where(inArray(attachmentsTable.id, leakedRowIds));

  // 3. Guard (mirrors freeDetachedReceipts): spare any object still referenced
  // by a surviving expense; free the rest.
  const stillReferenced = await db
    .select({ fileUrl: attachmentsTable.fileUrl })
    .from(attachmentsTable)
    .where(inArray(attachmentsTable.fileUrl, candidateUrls));
  const referenced = new Set(stillReferenced.map((r) => r.fileUrl));

  const objectStorage = new ObjectStorageService();
  let reclaimed = 0;
  let spared = 0;
  let missing = 0;

  for (const url of candidateUrls) {
    if (referenced.has(url)) {
      spared++;
      continue;
    }
    try {
      await objectStorage.deleteObjectEntity(url);
      reclaimed++;
    } catch (err) {
      if (err instanceof ObjectNotFoundError) {
        missing++;
        continue;
      }
      logger.warn(
        { event: "RECLAIM_DELETED_RECEIPT_FAILED", objectPath: url, err },
        "Failed to free leaked receipt object",
      );
    }
  }

  logger.info(
    { event: "RECLAIM_DELETED_RECEIPTS_DONE", reclaimed, spared, missing },
    "Reclaimed leaked receipts from soft-deleted expenses",
  );

  return { reclaimed, spared, missing };
}
