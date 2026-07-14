---
name: Mobile jest timezone pinning
description: Mobile unit tests require a non-UTC timezone; TZ is pinned in jest globalSetup, not just the npm script
---
Rule: the mobile date-display suites (timeline-day-grouping, trip-detail.dates, expense-date-roundtrip) assert that bare `new Date("YYYY-MM-DD")` shifts a day vs `formatLocalDate`. That delta only exists in a negative-UTC-offset zone.

**Why:** originally only the `pnpm test` script set `TZ=America/New_York`, so running `npx jest` directly (UTC) made 7 assertions fail with correct===buggy. Fixed (Jul 2026) by adding `jest.global-setup.js` (sets `process.env.TZ ||= "America/New_York"`) wired via `globalSetup` in the package.json jest config — env set there propagates to workers.

**How to apply:** never remove the globalSetup or assume the npm script is the only entry point; new TZ-sensitive tests can rely on America/New_York being active under any jest invocation.
