import { logger } from "./logger";
import { purgeOrphanedUploads } from "../routes/storage";
import { cleanupOrphanedFiles } from "../jobs/cleanupOrphanedFiles";
import { cleanupAiJobs } from "../jobs/cleanupAiJobs";
import { runTripReminders } from "./tripReminders";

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

const DEFAULT_AI_JOBS_CLEANUP_INTERVAL_HOURS = 24;

/**
 * How often (in hours) the AI-jobs cleanup job runs.
 * Configurable via AI_JOBS_CLEANUP_INTERVAL_HOURS; falls back to 24h.
 */
function getAiJobsCleanupIntervalHours(): number {
  const raw = process.env.AI_JOBS_CLEANUP_INTERVAL_HOURS;
  if (raw === undefined || raw === "") return DEFAULT_AI_JOBS_CLEANUP_INTERVAL_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_AI_JOBS_CLEANUP_INTERVAL_HOURS;
  }
  return parsed;
}

let _aiJobsCleanupTimer: ReturnType<typeof setInterval> | null = null;

async function runAiJobsCleanup(): Promise<void> {
  logger.info("AI-jobs cleanup job: starting");
  try {
    const result = await cleanupAiJobs(logger);
    logger.info(result, "AI-jobs cleanup job: complete");
  } catch (err) {
    logger.error({ err }, "AI-jobs cleanup job: failed");
  }
}

/**
 * Start the recurring AI-jobs cleanup scheduler (daily by default).
 *
 * Deletes ai_jobs rows with status COMPLETED or FAILED whose completed_at is
 * older than 7 days. Safe to call only once; suppressed in test environments.
 */
export function startAiJobsCleanupScheduler(): void {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    logger.debug("AI-jobs cleanup scheduler suppressed in test environment");
    return;
  }

  if (_aiJobsCleanupTimer !== null) {
    logger.warn("AI-jobs cleanup scheduler already running — skipping duplicate start");
    return;
  }

  const intervalHours = getAiJobsCleanupIntervalHours();
  const intervalMs = intervalHours * 60 * 60 * 1000;

  logger.info({ intervalHours }, "AI-jobs cleanup scheduler started");

  _aiJobsCleanupTimer = setInterval(() => {
    void runAiJobsCleanup();
  }, intervalMs);

  _aiJobsCleanupTimer.unref();
}

const DEFAULT_TRIP_REMINDER_INTERVAL_HOURS = 24;

/**
 * How often (in hours) the in-process trip-reminder fallback runs.
 * Configurable via TRIP_REMINDER_INTERVAL_HOURS; falls back to 24h.
 */
function getTripReminderIntervalHours(): number {
  const raw = process.env.TRIP_REMINDER_INTERVAL_HOURS;
  if (raw === undefined || raw === "") return DEFAULT_TRIP_REMINDER_INTERVAL_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_TRIP_REMINDER_INTERVAL_HOURS;
  }
  return parsed;
}

let _tripReminderTimer: ReturnType<typeof setInterval> | null = null;

async function runTripReminderJob(): Promise<void> {
  logger.info("Trip-reminder job: starting (in-process fallback)");
  try {
    const result = await runTripReminders();
    logger.info(result, "Trip-reminder job: complete (in-process fallback)");
  } catch (err) {
    logger.error({ err }, "Trip-reminder job: failed (in-process fallback)");
  }
}

/**
 * Start the in-process trip-reminder scheduler (daily by default).
 *
 * This is a FALLBACK for the primary Replit Scheduled Deployment that runs the
 * standalone `sendTripReminders` entry point. Dedupe columns on the trips table
 * make it safe for both mechanisms to run — once a reminder is stamped it never
 * re-sends. Suppressed in test environments; runs once shortly after boot.
 */
export function startTripReminderScheduler(): void {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    logger.debug("Trip-reminder scheduler suppressed in test environment");
    return;
  }

  if (_tripReminderTimer !== null) {
    logger.warn("Trip-reminder scheduler already running — skipping duplicate start");
    return;
  }

  const intervalHours = getTripReminderIntervalHours();
  const intervalMs = intervalHours * 60 * 60 * 1000;

  logger.info({ intervalHours }, "Trip-reminder scheduler started (in-process fallback)");

  // Run shortly after boot so a freshly-restarted server still fires today's
  // reminders without waiting a full interval.
  const kickoff = setTimeout(() => {
    void runTripReminderJob();
  }, 60_000);
  kickoff.unref();

  _tripReminderTimer = setInterval(() => {
    void runTripReminderJob();
  }, intervalMs);

  _tripReminderTimer.unref();
}
