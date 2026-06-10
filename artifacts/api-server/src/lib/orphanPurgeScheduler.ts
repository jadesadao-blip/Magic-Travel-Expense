import { logger } from "./logger";
import { purgeOrphanedUploads } from "../routes/storage";
import { cleanupOrphanedFiles } from "../jobs/cleanupOrphanedFiles";

const DEFAULT_PURGE_INTERVAL_HOURS = 24;

/**
 * How often (in hours) the scheduled purge job should fire.
 * Configurable via ORPHAN_PURGE_INTERVAL_HOURS; falls back to 24h for any
 * unset/invalid/non-positive value.
 */
function getPurgeIntervalHours(): number {
  const raw = process.env.ORPHAN_PURGE_INTERVAL_HOURS;
  if (raw === undefined || raw === "") return DEFAULT_PURGE_INTERVAL_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_PURGE_INTERVAL_HOURS;
  }
  return parsed;
}

let _timer: ReturnType<typeof setInterval> | null = null;

async function runPurge(): Promise<void> {
  logger.info("Orphaned-upload purge job: starting");
  try {
    const result = await purgeOrphanedUploads(logger);
    logger.info(result, "Orphaned-upload purge job: complete");
  } catch (err) {
    logger.error({ err }, "Orphaned-upload purge job: failed");
  }
}

/**
 * Start the recurring orphaned-upload cleanup job.
 *
 * Safe to call only once (subsequent calls are no-ops). Does nothing when
 * NODE_ENV is "test" or the VITEST env var is set so the scheduler never fires
 * during automated test runs.
 */
export function startOrphanPurgeScheduler(): void {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    logger.debug("Orphaned-upload purge scheduler suppressed in test environment");
    return;
  }

  if (_timer !== null) {
    logger.warn("Orphaned-upload purge scheduler already running — skipping duplicate start");
    return;
  }

  const intervalHours = getPurgeIntervalHours();
  const intervalMs = intervalHours * 60 * 60 * 1000;

  logger.info({ intervalHours }, "Orphaned-upload purge scheduler started");

  _timer = setInterval(() => {
    void runPurge();
  }, intervalMs);

  // Allow Node.js to exit even if the interval is still pending.
  _timer.unref();
}

const DEFAULT_CLEANUP_INTERVAL_HOURS = 24;

/**
 * How often (in hours) the orphaned-file cleanup job runs.
 * Configurable via ORPHANED_FILES_CLEANUP_INTERVAL_HOURS; falls back to 24h.
 */
function getCleanupIntervalHours(): number {
  const raw = process.env.ORPHANED_FILES_CLEANUP_INTERVAL_HOURS;
  if (raw === undefined || raw === "") return DEFAULT_CLEANUP_INTERVAL_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_CLEANUP_INTERVAL_HOURS;
  }
  return parsed;
}

let _cleanupTimer: ReturnType<typeof setInterval> | null = null;

async function runCleanup(): Promise<void> {
  logger.info("Orphaned-file cleanup job: starting");
  try {
    const result = await cleanupOrphanedFiles(logger);
    logger.info(result, "Orphaned-file cleanup job: complete");
  } catch (err) {
    logger.error({ err }, "Orphaned-file cleanup job: failed");
  }
}

/**
 * Start the recurring orphaned-file cleanup scheduler (nightly by default).
 *
 * Scans all GCS receipt objects, cross-checks against the attachments table,
 * and deletes objects with no DB match that are older than 48 hours.
 * Safe to call only once; suppressed in test environments.
 */
export function startCleanupOrphanedFilesScheduler(): void {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    logger.debug("Orphaned-file cleanup scheduler suppressed in test environment");
    return;
  }

  if (_cleanupTimer !== null) {
    logger.warn("Orphaned-file cleanup scheduler already running — skipping duplicate start");
    return;
  }

  const intervalHours = getCleanupIntervalHours();
  const intervalMs = intervalHours * 60 * 60 * 1000;

  logger.info({ intervalHours }, "Orphaned-file cleanup scheduler started");

  _cleanupTimer = setInterval(() => {
    void runCleanup();
  }, intervalMs);

  _cleanupTimer.unref();
}
