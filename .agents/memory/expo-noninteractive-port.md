---
name: Expo mobile web white-screen fixes
description: Three layered fixes required to make the Expo app render in the canvas "Simulate on Web" iframe.
---

# Expo mobile "Simulate on Web" — white screen root causes

## Fix 1 — `CI=1` instead of `--non-interactive`
Expo SDK 54 dropped `--non-interactive`; use `export CI=1` in `start.sh` instead.
Metro still bundles on-demand, just without the TUI and HMR.

## Fix 2 — Font guard needs web bypass
`_layout.tsx` had:
```tsx
if (!fontsLoaded && !fontError) return null;
```
On web, `FontFace.load()` promises hang silently inside a cross-origin iframe — `fontsLoaded` stays false and `fontError` stays null forever → component returns null permanently.

**Fix:** add `&& Platform.OS !== "web"` so web skips the guard and proceeds.

## Fix 3 — SplashScreen.preventAutoHideAsync() must be guarded (ROOT CAUSE of white screen)
`SplashScreen.preventAutoHideAsync()` was called unconditionally at **module level**, before any React rendering. On web, `expo-splash-screen` implements this by setting CSS that hides `#root` immediately. If `hideAsync()` is never called (fonts hang → `fontsLoaded` never true → useEffect never fires), the root stays hidden → permanent white screen even though React is rendering correctly underneath.

**Fix:**
```tsx
if (Platform.OS !== "web") {
  SplashScreen.preventAutoHideAsync();
}
```
The splash animation is already skipped on web, so there's no reason to hide the root at all.

## Belt-and-suspenders (added alongside Fix 3)
Also updated the `hideAsync` useEffect to include `|| Platform.OS === "web"`:
```tsx
if (fontsLoaded || fontError || Platform.OS === "web") {
  SplashScreen.hideAsync();
}
```

**Why all three are needed:** Each fix targets a different layer — Metro serving, component render gate, and CSS visibility gate. All three must pass for the app to appear in the canvas iframe.

**How to diagnose:** if canvas shows white after Metro is confirmed healthy (curl 200):
1. Check `_layout.tsx` for `return null` guarded only on font/loading state → add `&& Platform.OS !== "web"`
2. Check `SplashScreen.preventAutoHideAsync()` is wrapped in `if (Platform.OS !== "web")`
3. Restart the expo workflow after any `_layout.tsx` change (CI=1 disables HMR)
