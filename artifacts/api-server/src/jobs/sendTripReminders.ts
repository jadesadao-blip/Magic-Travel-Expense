/**
 * Standalone entry point for the daily trip-reminder job.
 *
 * Runs the reminder logic exactly once and exits, making it suitable for a
 * Replit Scheduled Deployment (daily cadence). The always-on server also runs
 * an in-process daily scheduler as a fallback, but the scheduled deployment is
 * the primary mechanism.
 *
 * Run locally:  node artifacts/api-server/dist/jobs/sendTripReminders.mjs
 */

import { logger } from "../lib/logger";
import { runTripReminders } from "../lib/tripReminders";

async function main(): Promise<void> {
  const result = await runTripReminders();
  logger.info(result, "Trip reminder job finished");
}

main()
  .then(() => {
    // Flush logs then exit cleanly so the scheduled run terminates.
    setTimeout(() => process.exit(0), 100);
  })
  .catch((err) => {
    logger.fatal({ err }, "Trip reminder job crashed");
    setTimeout(() => process.exit(1), 100);
  });
