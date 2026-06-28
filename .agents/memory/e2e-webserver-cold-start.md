---
name: Playwright webServer vs globalSetup cold-start race
description: Why expense-tracker e2e fails on a cold checkout with "Cannot find module dist/index.mjs"
---

The expense-tracker Playwright config relied on `globalSetup` (e2e/global-setup.cjs) to esbuild `artifacts/api-server/dist/` before the `webServer` entry runs `node dist/index.mjs`.

**Why it breaks:** Playwright launches `webServer` processes BEFORE the user `globalSetup` function resolves. On a cold validation checkout there is no committed `dist/` (it's a gitignored build artifact), so `webServer`'s `start` (`node dist/index.mjs`) fails instantly with `Error: Cannot find module .../dist/index.mjs` and the whole e2e suite aborts before any test runs. When `dist/` happens to be warm (a prior build), the same suite instead surfaced other infra issues (e.g. EADDRINUSE port conflicts) — the failure mode shifts with environment state, which is the tell that this is infra, not feature logic.

**How to apply:** Make the API webServer command build before serving — use the api-server `dev` script (`build && start`) instead of `start` alone in playwright.config.ts `webServer[0].command`. esbuild is ~3s cold and a near no-op warm, well under the 60s webServer timeout. Do NOT trust the globalSetup-pre-build comment; the race is real.

**Scope note:** These e2e failures are at the server build/startup (and downstream DB-seed) layer; they do not exercise expense-entry/per-person-split logic. Feature correctness is covered by the api-server integration tests and expense-tracker vitest unit tests, which run without the e2e harness.
