---
name: Expo mobile web white-screen fixes
description: All root causes and fixes for the canvas "Simulate on Web" showing a white screen for the Expo mobile app.
---

# Expo mobile "Simulate on Web" — white screen root causes

## Understanding the routing architecture

The canvas loads the mobile app at path `/mobile/` via the artifact router. The artifact router (running during canvas preview) has:
- `/` → static web app (Vite build dist)
- `/mobile/` → Metro dev server (port 8099)

REPLIT_EXPO_DEV_DOMAIN is NOT the same as REPLIT_DEV_DOMAIN — the Expo domain serves the VITE WEB APP (same static build), not Metro. Do not use REPLIT_EXPO_DEV_DOMAIN to test the Expo app; use `curl http://localhost:8099/` or take screenshots with `path="/mobile/"`.

## Fix 1 — `CI=1` instead of `--non-interactive`
Expo SDK 54 dropped `--non-interactive`; use `export CI=1` in `start.sh` instead.

## Fix 2 — Font guard needs web bypass
`_layout.tsx` had `if (!fontsLoaded && !fontError) return null`.
On web, `FontFace.load()` hangs silently in an iframe → permanent null render.
**Fix:** add `&& Platform.OS !== "web"` to the guard.

## Fix 3 — SplashScreen.preventAutoHideAsync() must be guarded
Called unconditionally at module level → hides #root via CSS → white screen if `hideAsync()` never fires.
**Fix:** `if (Platform.OS !== "web") { SplashScreen.preventAutoHideAsync(); }`
Also added `|| Platform.OS === "web"` to the `hideAsync()` useEffect condition.

## Fix 4 — ClerkLoaded must be skipped on web
`ClerkLoaded` renders children only when Clerk initializes. In sandboxed iframe contexts, Clerk may never set `isLoaded=true`.
**Fix:** `{Platform.OS === "web" ? appContent : <ClerkLoaded>{appContent}</ClerkLoaded>}`

## Fix 5 — artifact.toml paths must include /node_modules/ (ROOT CAUSE of white screen)
Metro's HTML shell has `<script src="/node_modules/.pnpm/expo-router@.../entry.bundle?...">` — root-relative. The artifact router only had `paths = ["/mobile/"]` for Metro. Bundle requests for `/node_modules/...` matched the `/` route (static web files) → 404 → no JS → white screen.

**Fix:** Update `artifact.toml` via `verifyAndReplaceArtifactToml` to add `/node_modules/` to the mobile service paths:
```toml
[[services]]
name = "expo"
paths = [ "/mobile/", "/node_modules/" ]
localPort = 8099
```

**Why this was previously removed:** Adding `/node_modules/` hijacked Vite dev server requests in a previous config. However, Vite's browser requests use `/@vite/...` and `/@id/...` paths, not `/node_modules/...` URL paths in the browser. The removal was overly cautious. Re-adding it is safe as long as Metro and Vite run on different ports.

## Summary: all 5 fixes must be present
1. `CI=1` in start.sh (Metro starts properly)
2. Font guard `&& Platform.OS !== "web"` (no null render on web)  
3. SplashScreen guard (root element not hidden on web)
4. ClerkLoaded skip on web (children render without waiting for Clerk)
5. `artifact.toml` paths include `/node_modules/` (bundle can be fetched)
