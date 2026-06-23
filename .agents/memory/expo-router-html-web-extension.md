---
name: Expo Router +html web-only platform extension
description: Files in app/ are bundled for all platforms; use +html.web.tsx not +html.tsx or expo-router/html crashes Hermes on Android.
---

## The Rule
Any file in Expo Router's `app/` directory that imports web-only APIs (e.g. `expo-router/html`, DOM APIs, `window`, `document`) **must** use the `.web.tsx` / `.web.ts` platform-specific extension. Plain `.tsx` gets included in the Android/iOS native bundle and crashes Hermes at startup.

## Why
Expo Router SDK 6.x does NOT automatically exclude `+html.tsx` from native builds — the special `+html` prefix only affects routing/rendering, not Metro's file resolution. Metro bundles every file in `app/` for every platform unless the filename ends with `.ios.tsx`, `.android.tsx`, or `.web.tsx`.

`expo-router/html` exports `ScrollViewStyleReset` which depends on browser APIs not present in Hermes → uncaught `TypeError` at module-load time → Expo Go shows "Something went wrong" on Android startup (before React mounts, so the app's own ErrorBoundary cannot catch it).

## How to Apply
- If you need a web-only HTML wrapper: name it `app/+html.web.tsx`.
- Metro silently excludes `.web.*` files from Android/iOS bundles.
- You can verify: compile the Android bundle (without `transform.bytecode`) and `grep -c "ScrollViewStyleReset"` — must be 0.
- Same rule applies to any file in `app/` that uses `window`, `document`, `expo-router/html`, `react-dom`, or any browser-only import.
