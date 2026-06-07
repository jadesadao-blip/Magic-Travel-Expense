import { Router, type IRouter } from "express";
import { vitestWatcher, type RunSnapshot } from "../lib/vitest-watcher";

const router: IRouter = Router();

/**
 * GET /api/test-results/stream
 *
 * SSE endpoint — dev only.  On connect the client receives the current
 * watcher snapshot immediately, then gets an `update` event every time
 * vitest finishes or starts a new run.  The connection stays open
 * indefinitely; the watcher process outlives individual client connections.
 */
router.get("/test-results/stream", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.status(404).json({ error: "Not found" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const send = (snapshot: RunSnapshot) => {
    res.write(`event: update\ndata: ${JSON.stringify(snapshot)}\n\n`);
  };

  // Send current state immediately so the badge shows right away
  send(vitestWatcher.getSnapshot());

  // Subscribe to future updates
  vitestWatcher.on("update", send);

  // Heartbeat to keep the connection alive through proxies
  const heartbeat = setInterval(() => {
    res.write(":ping\n\n");
  }, 25000);

  const cleanup = () => {
    clearInterval(heartbeat);
    vitestWatcher.off("update", send);
  };

  req.on("close", cleanup);
});

/**
 * POST /api/test-results/rerun
 *
 * Tells the watcher to re-run all tests by sending 'r' to vitest's stdin.
 * Dev only.
 */
router.post("/test-results/rerun", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.status(404).json({ error: "Not found" });
    return;
  }

  vitestWatcher.triggerRerun();
  res.json({ ok: true });
});

export default router;
