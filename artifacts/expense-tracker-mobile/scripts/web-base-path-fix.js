/**
 * web-base-path-fix.js
 *
 * Prepended to the top of every emitted bundle by a wrapped
 * `serializer.customSerializer` (see metro.config.js) so it runs BEFORE the
 * main module (expo-router/entry) evaluates and before Expo Router reads the
 * current URL. (A wrapped `serializer.getPolyfills` does NOT work here — Expo's
 * web serializer never includes the polyfill in the web bundle.)
 *
 * Why this is needed: the artifact is served under its preview path `/mobile`.
 * Expo Router's `stripBaseUrl` helper is a no-op in development
 * (`if (process.env.NODE_ENV !== 'development')`), so the
 * `experiments.baseUrl: "/mobile"` configured in app.json is only honored in
 * production exports — the dev server ignores it. As a result, when the app is
 * loaded at `/mobile`, the router reads `window.location.pathname === "/mobile"`,
 * finds no route named `mobile`, and renders its "Unmatched Route" screen.
 *
 * Fix: on web in development, strip the `/mobile` prefix from the pathname via
 * history.replaceState before the router initializes, so the index (login)
 * route matches. Production is untouched — there Expo Router strips the base
 * path itself.
 *
 * This is a no-op on native (no `window.location`) and in production
 * (`__DEV__ === false`).
 */
(function () {
  // Production web exports honor experiments.baseUrl via Expo Router's own
  // stripBaseUrl, so this shim is dev-only. __DEV__ is injected by Metro at the
  // very top of the bundle (before polyfills), unlike process.env.NODE_ENV,
  // which is not yet populated when a polyfill runs.
  if (typeof __DEV__ !== "undefined" && __DEV__ === false) {
    return;
  }
  if (
    typeof window === "undefined" ||
    !window.location ||
    !window.history ||
    typeof window.history.replaceState !== "function"
  ) {
    return;
  }
  var base = "/mobile";
  var p = window.location.pathname;
  if (p === base || p.indexOf(base + "/") === 0) {
    var rest = p.slice(base.length) || "/";
    window.history.replaceState(
      null,
      "",
      rest + window.location.search + window.location.hash,
    );
  }
})();
