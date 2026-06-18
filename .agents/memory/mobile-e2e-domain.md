---
name: Mobile e2e domain is the web app (UNLESS you proxy Metro)
description: REPLIT_EXPO_DEV_DOMAIN resolves to the Vite web app by default; mobile e2e can hit REAL Expo Metro via e2e/metro-proxy.ts (installExpoMetroProxy).
---

## SUPERSEDED for real-mobile tests: use the Metro proxy

To test the ACTUAL Expo app (not the web app) in a mobile e2e spec, use `e2e/metro-proxy.ts` → `installExpoMetroProxy(context)`. It does `page.route(/pike\.replit\.dev/)` to proxy `expo.pike` → Metro (`localhost:8082`) AND proxies `/api` on `pike.replit.dev` via **node-side fetch** with permissive CORS headers (defeats Chrome Private Network Access + CORS). With the proxy, the Expo `summary.tsx` renders real RN-Web testIDs. `settlement-parity.spec.ts` uses two browser contexts: mobile WITH proxy (`/trip/summary?tripId=`), web WITHOUT proxy (`WEB_ORIGIN/trips/:id`). Seed data node-side via global `fetch` with a Clerk backend sign-in ticket. Avoid `networkidle` (SSE keeps it open) — wait on specific testids.

## The default (no proxy) rule

`REPLIT_EXPO_DEV_DOMAIN` (`*.expo.pike.replit.dev`) serves the **Vite web app** (expense-tracker, port 5000) by default, NOT the Expo Metro dev server (port 8082). This is a Replit proxy configuration detail — the expo subdomain is mapped to the web artifact's port.

**Why:** `curl https://${REPLIT_EXPO_DEV_DOMAIN}/` returns `/@vite/client` HMR code, confirming Vite is serving that domain. The Expo Metro server runs on port 8082 but is not publicly tunneled via the expo subdomain.

## How to apply

Mobile e2e specs in `artifacts/expense-tracker-mobile/e2e/` must use **web app patterns**, not Expo/React Native patterns:

| Aspect | Web app (correct for e2e) | Expo app (NOT accessible via expo domain) |
|---|---|---|
| Trip detail route | `/trips/${tripId}` | `/trip/${tripId}` |
| Edit modal | `EditExpenseModal` | `AddExpenseSheet` |
| Edit modal title | `ແກ້ໄຂລາຍຈ່າຍ` | `ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ` |
| Description input | `data-testid="input-description"` | `placeholder="ຄ່າໃຊ້ຈ່າຍ"` |
| Amount input | `data-testid="input-amount"` | `placeholder="0.00"` |
| Save button | `data-testid="button-save-expense"` | `getByText("ບັນທຶກ")` |

## API seeding in page.evaluate

Since the expo domain IS the web app, same-origin relative API paths work:
```ts
await fetch(`/api${path}`, { method, headers, body })  // ✅ Vite proxy forwards this
await fetch(`${API_ORIGIN}/api${path}`, ...)           // ❌ cross-origin CORS failure
```

The Clerk session cookie is forwarded automatically with same-origin fetches. No explicit `Authorization` header needed.

## Navigation

- Direct URL `/trips/${tripId}` works (web app SPA routing handles it).
- Direct URL `/trip/${tripId}` returns 404 (no such web app route).
- Do NOT navigate via the home screen trip card — the web app's dashboard card links to `/trips/${tripId}` but finding the card by `trip-card-${id}` testID fails (that testID only exists in the Expo app, not the web app).
