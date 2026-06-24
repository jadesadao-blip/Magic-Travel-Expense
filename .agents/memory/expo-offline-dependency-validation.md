---
name: Expo start crashes on dependency-version validation
description: expo start dies with "Unexpected end of JSON input" when the bundled-native-modules fetch returns an empty body; fix with EXPO_OFFLINE=1
---

`expo start` runs `validateDependenciesVersions` at boot, which fetches the
SDK's bundled-native-module list from the Expo API (`sdks/<v>/native-modules`).
In this sandbox that request intermittently returns HTTP 200 with an **empty
body**, so `response.json()` throws a raw `SyntaxError: Unexpected end of JSON
input`. That error is not a `CommandError` with code OFFLINE/API, so the CLI's
catch rethrows it instead of falling back to the local map — killing Metro on
startup (`ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL ... dev: sh scripts/start.sh`).

**Fix:** export `EXPO_OFFLINE=1` in the mobile artifact's `scripts/start.sh`
before `expo start`. The guard `!_env.env.EXPO_OFFLINE` in
`@expo/cli .../dependencies/bundledNativeModules.ts` then skips the network
fetch entirely and reads the local `expo/bundledNativeModules.json`. Expo logs
"Skipping dependency validation in offline mode" and Metro serves normally.

**Why:** offline mode trades remote emergency-version overrides (rarely needed
in dev) for a deterministic, network-independent startup.

**How to verify:** the kind="mobile" workflow log does NOT refresh on
restart_workflow, so don't trust the stale workflow log. Instead run
`EXPO_OFFLINE=1 pnpm exec expo start --port <spare>` from the artifact dir with
a `timeout` and confirm "Skipping dependency validation in offline mode" +
"Waiting on http://localhost:<port>".
