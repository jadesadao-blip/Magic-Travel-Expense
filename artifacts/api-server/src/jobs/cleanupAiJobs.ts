import { and, inArray, lt, sql } from "drizzle-orm";
import { db, aiJobsTable } from "@workspace/db";
import type { Logger } from "pino";

const RETENTION_DAYS = 7;

export interface CleanupAiJobsResult {
  deleted: number;
}

/**
 * Delete completed and failed AI job rows that are older than RETENTION_DAYS.
 *
 * Rows with status PENDING or IN_PROGRESS are never touched so that in-flight
 * jobs are not accidentally removed. Only rows where completed_at is set and
 * older than the retention window are eligible.
 */
export async function cleanupAiJobs(log: Logger): Promise<CleanupAiJobsResult> {
  const cutoff = sql`NOW() - INTERVAL '${sql.raw(String(RETENTION_DAYS))} days'`;

  const deleted = await db
    .delete(aiJobsTable)
    .where(
      and(
        inArray(aiJobsTable.status, ["COMPLETED", "FAILED"]),
        lt(aiJobsTable.completedAt, cutoff),
      ),
    )
    .returning({ id: aiJobsTable.id });

  log.info({ count: deleted.length }, "AI-jobs cleanup: deleted stale rows");

  return { deleted: deleted.length };
}
