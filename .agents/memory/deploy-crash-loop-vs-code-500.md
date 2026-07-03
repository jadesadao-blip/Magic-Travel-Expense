---
name: Deployment healthcheck 500s can mean crash-loop, not app code
description: fetch_deployment_logs only shows orchestrator-level healthcheck results, not app stdout/stderr; a "500 on every request" during deploy healthchecks can mean the backend process is crash-looping on startup (never truly serving), not that Express is returning 500.
---

`fetch_deployment_logs` surfaces orchestrator events (process start/stop,
healthcheck pass/fail) but NOT the deployed process's own stdout/stderr
(pino/console output). A healthcheck reporting HTTP 500 on literally every
request does not prove the app's own error handler is firing — it can also be
the platform's proxy responding while the upstream process crashes and
restarts in a loop before ever calling `app.listen()`.

**How to verify which one it is:** reproduce the exact production start command
(`node --enable-source-maps dist/index.mjs` with `NODE_ENV=production`) as a
temporary workflow with `configureWorkflow` (not raw bash — bash tool env can
silently lack values that real secrets/integration env vars have) and read its
own logs directly. A top-level throw during module import (e.g. a required
integration env var missing) kills the process before `Server listening` ever
logs — this looks identical to "500 on every request" from the outside but is
a completely different bug class than a request-time error.

**Why:** wasted a full debugging pass fixing a real-but-insufficient cause
(express-rate-limit trust proxy) before finding the actual blocker (a
crash-at-import-time due to an unprovisioned AI integration) was hiding behind
the same symptom.

**How to apply:** when a deploy fails with "healthcheck returned 500" on
every single request with zero variance, suspect a startup crash-loop first,
not per-request logic. Stand up a debug workflow mirroring the exact prod run
command to see real app logs before hypothesizing further in the dark.
