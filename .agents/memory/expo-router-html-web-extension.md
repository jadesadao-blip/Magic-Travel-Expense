---
name: expo-router +html.tsx rules
description: Rules for app/+html.tsx in Expo Router 6 - no expo-router/html import, keep as +html.tsx (not .web.tsx), inline CSS only.
---

## Rule
- Keep the file named `app/+html.tsx` (NOT `+html.web.tsx`). Renaming to `.web.tsx` causes Expo Router to log "Invalid route ./+html.web.tsx" because the ignore list regex `/^\.\/\+(html|native-intent)\.[tj]sx?$/` only matches `+html.tsx`, not `+html.web.tsx`.
- Do NOT import `expo-router/html` (ScrollViewStyleReset etc.) — it was bundled in the Android build before Expo Router's ignore list excluded it, causing a module init crash.
- Use inline `<style dangerouslySetInnerHTML>` for web-only CSS instead.
- If typed-routes generate a degenerate `.expo/types/router.d.ts`, run `touch app/index.tsx` to force Metro's watcher to regenerate it.

## Why
Expo Router's route processor ignore list: `[/^\.\/\+(html|native-intent)\.[tj]sx?$/]` — correctly ignores `+html.tsx` from routes and from the Android bundle. The `.web.tsx` extension bypasses this ignore list but causes web route errors.
