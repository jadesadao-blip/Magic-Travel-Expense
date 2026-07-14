import { test, type Page } from "@playwright/test";
import { todayString } from "@workspace/dates";
import { signInAs, getClerkToken } from "./session";

/**
 * Returns an ISO-8601 date string offset from today by `daysFromToday`.
 *
 * Uses `todayString()` (local-timezone date) as the base to avoid the UTC
 * off-by-one-day bug: `new Date()` in UTC-negative timezones can return
 * tomorrow's UTC date during the final hours of the local day.
 *
 * Shared by all mobile e2e specs that need trip date ranges or expense dates.
 */
export function toIso(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T00:00:00.000Z`;
}

/**
 * Returns true if the Expo Metro dev server is reachable at the configured
 * METRO_PORT. Used by Metro-dependent e2e specs to skip gracefully when Metro
 * is not running.
 *
 * METRO_PORT is resolved by playwright.config.ts: an explicit env var wins,
 * otherwise the config probes ports 8081-8099 for a live Metro at startup and
 * writes the discovered port back into process.env.METRO_PORT. The 8082
 * fallback here only applies when this module is used outside a Playwright
 * run.
 *
 * The probe hits /status and requires "packager-status:running" in the body —
 * the same readiness signal scripts/dev-server.js uses — so a non-Metro
 * service on the port can't produce a false positive.
 */
export async function checkMetroAvailable(): Promise<boolean> {
  const port = process.env.METRO_PORT ?? "8082";
  const url = `http://localhost:${port}/status`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2_000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return false;
      const body = await res.text();
      return body.includes("packager-status:running");
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

/**
 * True when this run is expected to have Metro available, so an unreachable
 * Metro must FAIL the suite instead of silently skipping every gated spec:
 *  - PLAYWRIGHT_WITH_METRO=true — Playwright itself starts Metro (webServer),
 *    so "Metro unreachable" means the startup failed, a real error.
 *  - METRO_REQUIRED=1 — explicit operator opt-in (e.g. CI with a pre-started
 *    Metro workflow) that skipping is never acceptable.
 */
export function isMetroRequired(): boolean {
  return (
    process.env.PLAYWRIGHT_WITH_METRO === "true" ||
    process.env.METRO_REQUIRED === "1"
  );
}

/** Fails loudly (throw) when Metro is required but unreachable; otherwise
 * prints a prominent warning so a skipped run can't be mistaken for a pass. */
function handleMetroUnavailable(label: string): void {
  const port = process.env.METRO_PORT ?? "8082";
  const msg =
    `Expo Metro dev server is NOT reachable on port ${port} — ` +
    `every test in "${label}" will be SKIPPED, not run. ` +
    `Start the Expo workflow (or run with PLAYWRIGHT_WITH_METRO=true), ` +
    `or set METRO_PORT explicitly if Metro runs on a different port.`;
  if (isMetroRequired()) {
    throw new Error(
      `[metro-guard] ${msg} (Metro was required for this run: ` +
        `PLAYWRIGHT_WITH_METRO/METRO_REQUIRED is set, so skipping is treated as a failure.)`,
    );
  }
  console.warn(
    `\n${"!".repeat(72)}\n[metro-guard] WARNING: ${msg}\n${"!".repeat(72)}\n`,
  );
}

/**
 * Shared context object passed to the `fn` callback of `describeMetroOnly`.
 * `token` is populated by the sign-in `beforeAll` and available to every test.
 * `storageStatePath` is the path used for `test.use({ storageState })` so
 * tests that create their own browser contexts can reuse the same saved state.
 */
export interface MetroCtx {
  token: string;
  storageStatePath: string;
}

/**
 * Options for `describeMetroOnly`.
 */
export interface DescribeMetroOptions {
  /** Clerk email to sign in as. Defaults to `magic.employee@example.com`. */
  email?: string;
  /**
   * Override the sign-in URL (e.g. `http://localhost:8082/sign-in` for specs
   * that target the Metro dev server directly instead of the proxied origin).
   */
  signInUrl?: string;
  /** Pass `true` when the sign-in context must ignore HTTPS cert errors. */
  ignoreHTTPSErrors?: boolean;
  /**
   * Optional async hook called on the sign-in page *before* `signInAs`.
   * Use it to install route intercepts such as `installExpoMetroProxy`.
   */
  beforeSignIn?: (page: Page) => Promise<void>;
}

/**
 * Drop-in replacement for `test.describe` in Metro-only e2e specs.
 *
 * Automatically wires up the three-step Metro guard so individual specs never
 * need to repeat the boilerplate:
 *
 *   1. `beforeAll` — checks whether the Metro dev server is reachable.
 *   2. `beforeEach` — skips the test with an informative message when Metro
 *      is not available.
 *   3. `beforeAll` — signs in via the backend-ticket strategy and saves the
 *      Clerk storage state for the describe block.
 *
 * The browser context (and each test page) is pinned to the Metro dev server
 * base URL (`http://localhost:{METRO_PORT}`) regardless of the global Playwright
 * `baseURL`. This is critical: without it the global baseURL (the Vite web app)
 * would be used, sign-in cookies would be saved for the wrong origin, and every
 * navigation would land on the web app rather than the Expo bundle — causing
 * every test to time out waiting for Metro-specific testIDs.
 *
 * Usage:
 * ```ts
 * describeMetroOnly("My Suite", (ctx) => {
 *   test("does something", async ({ page }) => {
 *     // ctx.token — Bearer token for API calls
 *     // ctx.storageStatePath — path to the saved Clerk storage state
 *   });
 * });
 * ```
 */
export function describeMetroOnly(
  label: string,
  fn: (ctx: MetroCtx) => void,
  options: DescribeMetroOptions = {},
): void {
  const {
    email = "magic.employee@example.com",
    signInUrl,
    ignoreHTTPSErrors = false,
    beforeSignIn,
  } = options;

  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const storageStatePath = `/tmp/metro-${slug}-storageState.json`;

  const metroPort = process.env.METRO_PORT ?? "8082";
  const metroBaseUrl = `http://localhost:${metroPort}`;

  const ctx: MetroCtx = { token: "", storageStatePath };
  let metroAvailable = false;

  test.describe(label, () => {
    // Pin the baseURL to the Metro dev server for every test in this block.
    // If Metro is not running, `beforeEach` skips the test before any
    // navigation occurs, so the override is harmless when Metro is absent.
    test.use({ storageState: storageStatePath, baseURL: metroBaseUrl });

    test.beforeAll(async () => {
      metroAvailable = await checkMetroAvailable();
      if (!metroAvailable) {
        // Throws (failing the suite) when Metro was required for this run;
        // otherwise prints a prominent warning so a fully-skipped run can't
        // be mistaken for a green pass.
        handleMetroUnavailable(label);
      }
    });

    test.beforeEach(async ({}, testInfo) => {
      testInfo.skip(
        !metroAvailable,
        `Expo Metro dev server not reachable on port ${metroPort} — start the Expo workflow or set METRO_PORT to the correct port`,
      );
    });

    test.beforeAll(async ({ browser }) => {
      if (!metroAvailable) return;
      // Create a sign-in context pinned to the Metro origin so that cookies
      // are saved for localhost:8082, not for the web-app domain.
      const bCtx = await browser.newContext({
        storageState: undefined,
        baseURL: metroBaseUrl,
        ...(ignoreHTTPSErrors ? { ignoreHTTPSErrors: true } : {}),
      });
      const p = await bCtx.newPage();
      if (beforeSignIn) await beforeSignIn(p);
      // Default sign-in URL resolves to http://localhost:{METRO_PORT}/ (landing screen)
      await signInAs(p, email, signInUrl);
      ctx.token = await getClerkToken(p);
      await bCtx.storageState({ path: storageStatePath });
      await bCtx.close();
    });

    fn(ctx);
  });
}
