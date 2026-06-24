---
name: Reanimated 4 requires New Architecture
description: Why disabling newArchEnabled crashes the Expo Go native app at startup while web keeps working
---

# Reanimated 4 requires the New Architecture

`react-native-reanimated@4` (with `react-native-worklets`) runs **only** on the React Native New Architecture (bridgeless) or web. At module-init it executes:

```js
if (__DEV__ && !globalThis.RN$Bridgeless && !SHOULD_BE_USE_WEB) {
  throw new ReanimatedError('Reanimated 4 supports only the React Native New Architecture and web.');
}
```

**Symptom:** Expo Go on a real device shows the native load-error screen ("Something went wrong. Sorry about that. You can go back to Expo home or try to reload the project.") — this fires BEFORE React mounts, so the app's React ErrorBoundary never catches it. The **web preview keeps working** because `SHOULD_BE_USE_WEB` exempts web.

**Root cause seen here:** a commit "Disable React Compiler and New Architecture for stability" set `newArchEnabled: false` in `artifacts/expense-tracker-mobile/app.json`, which is incompatible with reanimated 4 already in deps. The Expo manifest then reports `newArchEnabled:false`, Expo Go sets `RN$Bridgeless` falsy, and the throw triggers.

**Fix:** set `"newArchEnabled": true` in `app.json` (SDK 54 default anyway), restart Metro, reload on device. `reactCompiler` can stay false — it's independent of reanimated.

**Verify without a device:** `curl -H "expo-platform: android" http://localhost:<metroPort>/` and grep the manifest for `newArchEnabled` — it must be `true`. The reanimated throw itself depends on the runtime `globalThis.RN$Bridgeless`, not on bundle contents, so rebuilding the bundle won't reveal the difference; the manifest flag is the thing to check.

**Why:** with reanimated 4 in the dependency tree you cannot run old-arch native at all; the only alternatives are enable new arch (correct) or downgrade reanimated to v3 (invasive). Never disable new arch "for stability" while reanimated 4 is present.
