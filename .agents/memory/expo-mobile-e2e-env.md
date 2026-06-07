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

## Metro restart pattern
`configureWorkflow({ name: "Expo Metro Dev", command: "cd artifacts/expense-tracker-mobile && npx expo start --web --port 8082", waitForPort: 8082 })` — do NOT use `restart_workflow` for mobile artifacts (always fails; see expo-workflow-health-check.md).
