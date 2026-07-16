---
name: e2e stale-port preflight
description: How the web e2e suite recovers from leftover servers of an interrupted run
---
Both Playwright webServer commands in the expense-tracker suite run `node e2e/ensure-port-free.cjs <port>` before their restart loops.

**Why:** an interrupted run leaves the restart-loop bash wrapper + server alive holding 8080/25762; the next run then aborts on test #1 with "SERVER DIED MID-RUN".

**How to apply:** the preflight is safe because Playwright only runs a webServer command when the health URL is NOT responding — any listener at that point is stale. It kills the leftover restart-loop parent first (marker "for attempt in 1 2 3") so it can't respawn, with a self-ancestry guard so it never kills the current run's own wrapper. Do NOT move this into global-setup.cjs: Playwright starts webServer processes before globalSetup resolves, so it would run too late.
