---
name: Expo Router +html.tsx — avoid expo-router/html import
description: +html.tsx must stay named +html.tsx; avoid importing expo-router/html; inline the CSS equivalent instead.
---

## The Rule
`app/+html.tsx` must keep its exact filename. Do **not** rename it to `+html.web.tsx` — Expo Router's route parser treats `+html.web.tsx` as a regular route (not the special HTML layout), fails because routes can't start with `+`, and renders "Uncaught Error: Invalid route" in the web bundle.

Inside `+html.tsx`, do **not** import from `expo-router/html` (e.g. `ScrollViewStyleReset`). That module uses browser-only APIs (`window`, `document`) that are absent in Hermes/Android. Even though `+html` is web-only in concept, Metro bundles it for ALL platforms (Android + iOS + web) because Expo Router SDK 6.x does not automatically exclude `app/+html.tsx` from native builds.

## Correct Pattern
Replace `<ScrollViewStyleReset />` with an inline `<style>` tag containing the equivalent CSS:
```tsx
// NO import from "expo-router/html" — that module crashes Hermes on Android
<style dangerouslySetInnerHTML={{ __html: `html,body{height:100%}body>div{display:flex;flex-direction:column;height:100%}` }} />
```

## Why
- `ScrollViewStyleReset` from `expo-router/html` accesses browser globals at module-init time.
- Metro bundles `app/+html.tsx` for Android/iOS/web equally in SDK 6.x.
- Hermes has no `window` / `document` → uncaught module-init error → Expo Go shows "Something went wrong" before React mounts.
- The inline CSS is functionally identical.

## Secondary Gotcha — Degenerate Typed Routes
If Metro regenerates `.expo/types/router.d.ts` in degenerate mode (fallback `RelativePathString` only, no specific routes), `tsc` will fail on all `router.push("/(auth)/sign-in")` style calls. Fix: run `touch app/index.tsx` to trigger the typed-routes watcher to re-scan and regenerate the file correctly.

## How to Verify
- `grep -c "ScrollViewStyleReset" <android-bundle>` → must be 0.
- `pnpm --filter @workspace/expense-tracker-mobile run check` → 0 errors.
