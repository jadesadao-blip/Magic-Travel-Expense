import { inArray } from "drizzle-orm";
import { db, attachmentsTable } from "@workspace/db";
import { ObjectStorageService } from "../lib/objectStorage";
import type { Logger } from "pino";

const ORPHAN_GRACE_PERIOD_HOURS = 48;

const objectStorageService = new ObjectStorageService();

export interface CleanupOrphanedFilesResult {
  scanned: number;
  orphansFound: number;
  deleted: number;
  skipped: number;
}

/**
 * Scan all receipt objects in GCS, cross-check against the attachments table,
 * and delete any that are no longer referenced by any DB record and are older
 * than the 48-hour grace period.
 *
 * The grace period protects objects whose attachment row was deleted moments
 * ago (e.g. by a concurrent DELETE /expenses/:id/attachments/:aid) from being
 * double-deleted before GCS propagates the first deletion.
 *
 * Returns a summary of what was found and removed.
 */
export async function cleanupOrphanedFiles(
  log: Logger,
): Promise<CleanupOrphanedFilesResult> {
  const cutoff = new Date(Date.now() - ORPHAN_GRACE_PERIOD_HOURS * 60 * 60 * 1000);

  const objects = await objectStorageService.listUploadObjects();

  if (objects.length === 0) {
    return { scanned: 0, orphansFound: 0, deleted: 0, skipped: 0 };
  }

  const allPaths = objects.map((o) => o.objectPath);

  const linkedRows = await db
    .select({ fileUrl: attachmentsTable.fileUrl })
    .from(attachmentsTable)
    .where(inArray(attachmentsTable.fileUrl, allPaths));
  const linkedPaths = new Set(linkedRows.map((r) => r.fileUrl));

  const orphans = objects.filter((o) => !linkedPaths.has(o.objectPath));

  const eligible = orphans.filter((o) => o.createdAt <= cutoff);
  const skipped = orphans.length - eligible.length;

  let deleted = 0;
  for (const orphan of eligible) {
    try {
      await objectStorageService.deleteObjectEntity(orphan.objectPath);
      log.info(
        { event: "ORPHANED_FILE_DELETED", objectPath: orphan.objectPath },
        "Deleted orphaned GCS file",
      );
      deleted++;
    } catch (error) {
      log.error(
        { event: "ORPHANED_FILE_DELETE_FAILED", objectPath: orphan.objectPath, err: error },
        "Failed to delete orphaned GCS file",
      );
    }
  }

  return { scanned: objects.length, orphansFound: orphans.length, deleted, skipped };
}
