---
name: Web e2e server-crash watchdog + restart loop
description: How the expense-tracker Playwright suite guards against one mid-run server crash producing dozens of false ERR_CONNECTION_REFUSED failures
---
The web e2e suite has two layers against server-death cascades:

1. **webServer restart loop** — both Playwright-managed webServer commands
   (api-server, vite) are wrapped in a `for attempt in 1 2 3` bash loop, so a
   mid-run process death self-heals within ~2s + boot time instead of killing
   every remaining spec.
2. **server-health-reporter.cjs** — a custom reporter that, on any
   connection-refused-looking failure, probes web `/` and API `/api/healthz`;
   if either is truly down it prints a "SERVER DIED MID-RUN" verdict and sends
   SIGINT to interrupt the run cleanly (one clear cause, not 60 noise
   failures). onEnd forces status "failed".

A json reporter also writes `/tmp/e2e-expense-tracker-results.json` so the
final verdict survives workflow console-log truncation — read that file, not
the tail of /tmp/logs, to judge a full run.

**Why:** a Jul 2026 full run showed 66 failures of which only 3 were real; the
rest were ERR_CONNECTION_REFUSED cascade after the dev server died mid-run.

**How to apply:** after a full run, `node -e` over the json file for
stats/unexpected. If you see the SERVER DIED banner, fix the server crash
first; per-spec failures after the banner (there should be none) are noise.
A verified-clean full run (Jul 14 2026): 186 passed, 4 failed = only the
known-broken travel-background-persistence spec.
