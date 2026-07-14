---
name: Expo dev domain routes to web Vite, not Metro
description: Why Expo Go on real phones crashed at startup and how Metro traffic reaches devices
---

The Replit Expo dev domain (REPLIT_EXPO_DEV_DOMAIN) forwards to the WEB app's Vite dev server (expense-tracker, port from PORT env), NOT to Metro (8099). Expo Go's manifest ("/" with `expo-platform` header / `application/expo+json` accept) and bundle fetches therefore hit Vite → HTML or 404 → blue "Something went wrong" screen on the device.

**Fix in place:** `expoGoMetroProxy()` plugin in `artifacts/expense-tracker/vite.config.ts` forwards Metro-specific requests to 127.0.0.1:EXPO_METRO_PORT (default 8099): expo headers, expo+json / multipart/mixed accepts, `platform=android|ios` query, `/.expo/`, `/symbolicate`, `/inspector`, `/logs`, `/status`, plus a raw TCP tunnel for `/hot` and `/message` websocket upgrades (fast refresh).

**Why:** platform routing can't be changed; the web Vite server is the only thing the expo domain reaches, so it must relay for Metro.

**How to apply:** if Expo Go devices crash at startup again, verify with `curl -H "expo-platform: android" -H "Accept: application/expo+json,application/json" https://$REPLIT_EXPO_DEV_DOMAIN/` → must return the manifest JSON (200), and the manifest's launchAsset URL must return 200 (~19MB). If either fails, check the web Vite server is running and the plugin is intact. Don't proxy all of /node_modules — Vite serves /node_modules/.vite/deps for the web app; the platform query heuristic covers Metro bundles.
