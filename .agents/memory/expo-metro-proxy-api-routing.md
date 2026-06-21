---
name: Expo Metro proxy API routing
description: installExpoMetroProxy must route expo-domain /api/* to localhost:8080, not Metro, or API calls silently fail.
---

## Rule

In `e2e/metro-proxy.ts`, `isApi` must be `u.pathname.startsWith("/api")` (no `!isExpo` guard). Expo-domain API calls must be routed to `http://localhost:${E2E_API_PORT}/api/...`, not to Metro.

## Why

When `EXPO_PUBLIC_DOMAIN` is not set, the Expo app makes API calls using relative URLs (e.g. `fetch("/api/trips/…")`). From the `expo.pike.replit.dev` origin these resolve to `expo.pike.replit.dev/api/…`. The old proxy treated ALL expo-domain requests as Metro bundle requests and forwarded them to `localhost:8082`. Metro has no API routes, so every API call returned 404, the summary screen never loaded, and the badge never appeared.

## How to apply

Target routing in `installExpoMetroProxy`:
- `isExpo && isApi` → `http://localhost:${E2E_API_PORT}${pathname}${search}`
- `isExpo && !isApi` → Metro (`metroOrigin + pathname + search`)
- `!isExpo && isApi` → `req.url()` (real pike API, fetched node-side)
- `!isExpo && !isApi` → `route.continue()` (untouched)

Ensure CORS headers are added for ALL `isApi` responses (including expo-domain ones).
