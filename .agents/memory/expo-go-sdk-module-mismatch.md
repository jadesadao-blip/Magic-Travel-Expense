---
name: Expo Go crash from SDK-mismatched expo modules
description: "Something went wrong" on a real device (web fine) can be an expo-* package major-version mismatch with the installed Expo SDK.
---

Rule: when Expo Go on a real device shows the blue "Something went wrong" screen while web works and the Metro android bundle compiles (curl `/.expo/.virtual-metro-entry.bundle?platform=android...` on the Metro port → 200), suspect expo-* package versions that don't match the SDK. Run `pnpm exec expo install --check` in the mobile artifact; fix runtime packages with `pnpm exec expo install <pkg>@<expected>` (dev-only @types/jest-expo mismatches are harmless).

**Why:** Expo Go ships fixed native modules for its SDK; JS from a different major (e.g. expo-file-system@56 / expo-sharing@56 on SDK 54, which expects ~19.x/~14.x) calls missing natives and crashes at startup on device only.

**How to apply:** Metro runs on port 8099 (`expo start --port 8099`); the Metro project root is the workspace root, so use the `.expo/.virtual-metro-entry.bundle` path to test native bundling. Restart the expo workflow after dependency changes.
