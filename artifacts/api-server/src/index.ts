import app from "./app";
import { logger } from "./lib/logger";
import path from "path";
import { vitestWatcher } from "./lib/vitest-watcher";
import { startOrphanPurgeScheduler } from "./lib/orphanPurgeScheduler";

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

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Start the recurring orphaned-upload cleanup job.
  startOrphanPurgeScheduler();

  // Start the vitest watcher in development so the SSE endpoint has live data
  if (process.env.NODE_ENV !== "production") {
    const cwd = process.cwd();
    const vitestBin = path.join(cwd, "node_modules", ".bin", "vitest");
    vitestWatcher.init(vitestBin, cwd);
    logger.info({ cwd }, "Vitest watcher started");
  }
});
