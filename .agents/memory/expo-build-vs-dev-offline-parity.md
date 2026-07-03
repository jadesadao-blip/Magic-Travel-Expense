---
name: Expo production build.js needs the same EXPO_OFFLINE fix as dev start.sh
description: scripts/build.js (production Metro bundling) and scripts/start.sh (dev Metro) are separate spawn sites; a fix applied to one (EXPO_OFFLINE=1) does not automatically apply to the other.
---

`start.sh` (dev workflow) sets `EXPO_OFFLINE=1` before `expo start` to skip
Expo CLI's network fetch of the bundled-native-modules list, which can crash
Metro at boot with "Unexpected end of JSON input" if that fetch returns an
empty body (see expo-offline-dependency-validation.md). `scripts/build.js`
(used only by the production deploy's build step) spawns `expo start`
independently and did NOT inherit this fix — it's a separate `spawn()` call
with its own env object.

**Why:** if the production build container has flaky/restricted egress to
Expo's API, `build.js`'s Metro crashes immediately, the build step's own
60-iteration health-poll loop times out ("Metro timeout"), the build fails,
and the run step (`server/serve.js`, otherwise instant to bind) never
executes — surfacing downstream as "the mobile artifact's port never opens"
with zero clue in the runtime logs about the real (build-phase) cause.

**How to apply:** whenever a fix to Expo CLI boot behavior (env vars, flags)
is made in one Expo-spawning script, grep for other scripts that also spawn
`expo start`/`expo export` (e.g. `scripts/build.js` vs `scripts/start.sh`) and
apply it there too — they do not share config.
