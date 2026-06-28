---
name: Expo Mobile E2E Environment Requirements
description: The .env.local vars needed for mobile e2e tests to authenticate and make API calls correctly against localhost:8082.
---

## The Rule
Mobile e2e tests against `E2E_BASE_URL=http://localhost:8082` require a `.env.local` file in `artifacts/expense-tracker-mobile/` with two `EXPO_PUBLIC_` variables. Without them, Clerk never initialises (`window.Clerk` stays undefined) and the app's API calls go to the wrong host.

## Required .env.local content
```
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=<value of CLERK_PUBLISHABLE_KEY secret>
EXPO_PUBLIC_DOMAIN=<value of REPLIT_DEV_DOMAIN secret>
```

**Why:** Expo Metro only injects env vars prefixed with `EXPO_PUBLIC_` into the JS bundle. `CLERK_PUBLISHABLE_KEY` and `REPLIT_DEV_DOMAIN` exist as Replit secrets but under the wrong names — they must be mirrored with the `EXPO_PUBLIC_` prefix.

**How to apply:** After any workspace reset or fresh clone, recreate `.env.local` in `artifacts/expense-tracker-mobile/` using the values from the Replit secrets `CLERK_PUBLISHABLE_KEY` and `REPLIT_DEV_DOMAIN`. Restart the `Expo Metro Dev` workflow afterwards so Metro re-bundles with the new env vars.

## Stale EXPO_PUBLIC_DOMAIN across isolated task-agent environments (HIGH-VALUE)
`.env.local` is gitignored and environment-specific, so its `EXPO_PUBLIC_DOMAIN` goes STALE when an isolated task-agent env is provisioned with a *different* `REPLIT_DEV_DOMAIN` (the env-specific suffix differs, e.g. `…-264colnmy71ka` vs `…-264colnmy71ka-puc1ren0`). Symptom: mobile summary/detail screen is stuck on the loading spinner forever; Node-side seeding/probe via `https://${REPLIT_DEV_DOMAIN}` returns 200, but the in-browser app API calls 404 against the OTHER domain (they hit a different environment's API/DB that lacks the just-seeded trip). The infinite spinner is because the screen does `if (isLoading || !summary) return spinner` — a failed query leaves `summary` undefined permanently.

**Why:** `EXPO_PUBLIC_` vars are inlined into the Metro bundle at build time from `.env.local`; the bundle therefore points the app's `getApiUrl()` at whatever domain was current when `.env.local` was written, which is not necessarily this env's domain.

**How to apply:** Before running mobile e2e in a fresh env, ensure `EXPO_PUBLIC_DOMAIN` in `.env.local` equals the CURRENT `$REPLIT_DEV_DOMAIN` exactly (suffix included): `sed -i "s|^EXPO_PUBLIC_DOMAIN=.*|EXPO_PUBLIC_DOMAIN=${REPLIT_DEV_DOMAIN}|" artifacts/expense-tracker-mobile/.env.local`, then restart Metro so it re-bundles. To debug a stuck spinner fast: attach `page.on("response", r => r.status()>=400 && log(r.url()))` — mismatched-host 404s are the tell.

## Metro restart pattern
`configureWorkflow({ name: "Expo Metro Dev", command: "cd artifacts/expense-tracker-mobile && npx expo start --web --port 8082", waitForPort: 8082 })` — do NOT use `restart_workflow` for mobile artifacts (always fails; see expo-workflow-health-check.md).
