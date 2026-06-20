import type { Page } from "@playwright/test";

/**
 * Make the Expo Metro mobile app renderable inside Playwright in this Replit
 * environment.
 *
 * Two environment quirks otherwise make the Expo surface unreachable from a
 * browser test:
 *
 *  1. The Metro dev server (localhost:8082) bootstraps a client-side redirect to
 *     the public `*.expo.pike.replit.dev` proxy domain — but that domain is
 *     mapped to the Vite WEB app, not Metro. A hard navigation there 404s on
 *     every Expo route.
 *  2. Once the document lives on the public `expo.pike` origin, the Expo app's
 *     API fetches to the `*.pike.replit.dev` API server are blocked by Chrome's
 *     Private Network Access policy ("local address space") and CORS.
 *
 * The fix is to intercept both at the Playwright layer and fulfil them from the
 * Node side (which has neither restriction):
 *
 *  - Requests to `*.expo.pike.replit.dev`           → proxied to Metro (localhost:8082)
 *  - `/api/*` requests to `*.pike.replit.dev`        → fetched server-side, with
 *                                                      permissive CORS headers added
 *
 * The browser still believes it is on the `expo.pike` origin (so the Expo app
 * stops redirecting), while every byte actually comes from Metro / the API.
 */
export async function installExpoMetroProxy(
  page: Page,
  metroOrigin = `http://localhost:${process.env.METRO_PORT ?? "8082"}`,
): Promise<void> {
  await page.route(/pike\.replit\.dev/, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const isExpo = u.host.includes("expo.pike.replit.dev");
    const isApi = !isExpo && u.pathname.startsWith("/api");

    // Anything on the bare pike domain that is not the API is left untouched.
    if (!isExpo && !isApi) return route.continue();

    const origin =
      req.headers()["origin"] ??
      `https://${process.env.REPLIT_EXPO_DEV_DOMAIN ?? u.host}`;
    const cors: Record<string, string> = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "*,Authorization,Content-Type",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    };

    // Short-circuit CORS preflight for API calls.
    if (isApi && req.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: cors, body: "" });
    }

    const target = isExpo
      ? `${metroOrigin}${u.pathname}${u.search}`
      : req.url();

    try {
      const headers: Record<string, string> = { ...req.headers() };
      delete headers.host;
      const method = req.method();
      const postBuf = method === "GET" || method === "HEAD" ? null : req.postDataBuffer();
      const resp = await fetch(target, {
        method,
        headers,
        body: postBuf ? new Uint8Array(postBuf) : undefined,
        redirect: "manual",
      });
      const body = Buffer.from(await resp.arrayBuffer());
      const respHeaders: Record<string, string> = {};
      resp.headers.forEach((v, k) => {
        const lk = k.toLowerCase();
        // Drop hop-by-hop / encoding headers that no longer match the body.
        if (lk === "content-encoding" || lk === "content-length") return;
        respHeaders[k] = v;
      });
      if (isApi) Object.assign(respHeaders, cors);
      return route.fulfill({ status: resp.status, headers: respHeaders, body });
    } catch {
      return route.abort();
    }
  });
}
