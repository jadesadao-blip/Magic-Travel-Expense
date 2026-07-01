---
name: Expo web dev base-path shim
description: Why an Expo artifact served under a preview path (/mobile) shows "Unmatched Route" in dev, and how to strip the base path reliably.
---

# Expo web dev base-path shim

An Expo Router artifact served under a preview path (e.g. `/mobile`) renders
Expo Router's **"Unmatched Route — Page could not be found"** in development,
even though `app.json` has `experiments.baseUrl: "/mobile"`.

**Why:** Expo Router's `stripBaseUrl` is a no-op in dev
(`if (process.env.NODE_ENV !== 'development') { ...strip... }`). So `baseUrl`
only takes effect in production exports; the dev server ignores it. At `/mobile`
the client router reads `window.location.pathname === "/mobile"`, finds no
`mobile` route, and shows Unmatched Route. `+html.tsx` (which has a redirect
script) is also NOT used in dev when `web.output` is unset (defaults to
"single" → Expo's own HTML template, not `+html.tsx`).

**Fix (the one that works):** a self-contained IIFE shim that strips the
`/mobile` prefix from `window.location.pathname` via `history.replaceState`
**before the router initializes**, prepended to the top of every emitted bundle
by wrapping `config.serializer.customSerializer` in `metro.config.js`. Gate the
injection at build time on `options.dev === true` so it never lands in
production bundles. The shim no-ops on native (no `window`).

**How to apply:** wrap `customSerializer` (only if it's a function), call the
original, then prepend the shim string to the `string` or `{code}` result. See
`artifacts/expense-tracker-mobile/metro.config.js` +
`scripts/web-base-path-fix.js`.

**Dead ends — do NOT retry:**
- Wrapping `serializer.getPolyfills` — Expo's **web** serializer never includes
  the appended polyfill in the web bundle (confirmed: zero source-string
  matches in the emitted bundle). `customSerializer` prepend is the fix.
- Relying on a runtime `process.env.NODE_ENV` guard inside injected top-level
  code: `NODE_ENV` isn't populated yet when code runs before the Metro prelude.
  Use `__DEV__` for runtime guards, or better, gate at build time via
  `options.dev`.

**Verification quirks:**
- `firecrawl` external_url screenshots capture too early → you only see the
  loading spinner (looks stuck) and they normalize away trailing slashes / may
  be cached. Do NOT trust them for this.
- Use real chromium via Playwright for ground truth. A system chromium exists on
  PATH at a `/nix/store/...-chromium-*/bin/chromium` path; pass it as
  `executablePath` (playwright's bundled headless-shell SIGSEGVs on this host —
  see playwright.config.ts findChromiumExecutable). Wait ~12-14s, then read
  `document.body.innerText` — home screen shows logo + "Sign In" + DEV role
  tester.
- Test only via the MAIN pike.replit.dev domain `/mobile` (serves Metro).
  `$REPLIT_EXPO_DEV_DOMAIN` serves the Vite WEB app, not Metro.
