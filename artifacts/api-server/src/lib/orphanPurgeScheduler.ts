import { logger } from "./logger";
import { purgeOrphanedUploads } from "../routes/storage";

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
