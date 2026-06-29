import app from "./app";
import { logger } from "./lib/logger";
import path from "path";
import { vitestWatcher } from "./lib/vitest-watcher";
import { startOrphanPurgeScheduler, startCleanupOrphanedFilesScheduler, startAiJobsCleanupScheduler, startTripReminderScheduler } from "./lib/orphanPurgeScheduler";
import { runStartupSeed, cleanupLegacyAdvanceCashCategories } from "./lib/startupSeed";
import { reclaimDeletedReceipts } from "./lib/reclaimDeletedReceipts";
import { runMigrations } from "./lib/runMigrations";
import { getMigrationStatus } from "./lib/migrationStatus";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function start() {
  // Apply pending migrations before accepting any traffic.
  await runMigrations();

  // One-time pre-traffic data cleanup of legacy duplicate advance-cash
  // sub-categories. Runs before app.listen so no request can race the
  // repoint-then-delete. Non-fatal: never block startup over a cleanup error.
  try {
    await cleanupLegacyAdvanceCashCategories();
  } catch (err) {
    logger.error({ err }, "Legacy advance-cash cleanup failed (non-fatal)");
  }

  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");

    // Seed reference data on every boot (idempotent — safe to re-run).
    void runStartupSeed();

    // One-off (idempotent) backfill: reclaim receipt storage leaked by expenses
    // soft-deleted before the per-delete cleanup fix. Runs post-listen so its
    // storage I/O never delays the health check; non-fatal on failure.
    void reclaimDeletedReceipts().catch((err) =>
      logger.error({ err }, "Reclaim deleted receipts failed (non-fatal)"),
    );

    // Start the recurring orphaned-upload cleanup job.
    startOrphanPurgeScheduler();

    // Start the nightly orphaned-file sweep (48-hour grace period).
    startCleanupOrphanedFilesScheduler();

    // Start the daily AI-jobs cleanup (deletes COMPLETED/FAILED rows older than 7 days).
    startAiJobsCleanupScheduler();

    // Start the in-process trip-reminder fallback (primary mechanism is the
    // Replit Scheduled Deployment running dist/jobs/sendTripReminders.mjs).
    startTripReminderScheduler();

    // Start the vitest watcher in development so the SSE endpoint has live data
    if (process.env.NODE_ENV !== "production") {
      const cwd = process.cwd();
      const vitestBin = path.join(cwd, "node_modules", ".bin", "vitest");
      vitestWatcher.init(vitestBin, cwd);
      logger.info({ cwd }, "Vitest watcher started");
    }
  });
}

start().catch((err) => {
  const { state } = getMigrationStatus();
  if (state === "failed") {
    logger.fatal(
      {
        event: "MIGRATION_FAILED",
        err,
      },
      "STARTUP ABORTED: database migration failed — check MIGRATION_FAILED events for details",
    );
  } else {
    logger.fatal({ err }, "Fatal error during startup");
  }
  process.exit(1);
});
