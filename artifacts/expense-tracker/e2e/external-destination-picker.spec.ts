import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { DESTINATION_LIST } from "../src/constants/destinations";

/**
 * E2E coverage for the destination picker on the external create-trip form
 * (artifacts/expense-tracker/src/pages/external/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The destination dropdown was enhanced with SVG country flags. Unit tests cover
 * the React form logic but cannot verify that:
 *   - The flag SVG actually appears inside the Select trigger after a choice.
 *   - The faded full-page flag background becomes visible when a destination
 *     is selected.
 *   - The value sent to the server is the canonical Lao label string (not an
 *     English name or a country code).
 *
 * Strategy
 * --------
 * We sign in once as a regular employee (beforeAll, saved to storageState),
 * then per-test:
 *   1. Intercept GET /api/me → isExternal:true so the app renders the external
 *      shell.
 *   2. Intercept GET /api/external/trips → empty list (nav sidebar).
 *   3. Intercept POST /api/external/trips → capture the request body and return
 *      a fake { id: FAKE_TRIP_ID } response.
 *   4. Intercept GET /api/external/trips/:id → return a minimal stub so the
 *      post-create redirect renders without a real DB hit.
 *   5. Navigate to /external/trips/new and interact with the dropdown.
 *
 * Covered
 *   ✓ selecting a destination renders the flag SVG inside the Select trigger
 *   ✓ the faded background flag element becomes visible after selection
 *   ✓ submitting the form sends the canonical Lao label to the server
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-dest-picker-clerk-state.json",
);

/** A fake trip ID returned by the mocked POST handler. */
const FAKE_TRIP_ID = 77_777;

/** Chosen destination: Thailand — has a real SVG flag component (TH). */
const DEST = DESTINATION_LIST.find((d) => d.code === "TH")!;

/** Fake /api/me payload that makes the app render the external shell. */
const EXTERNAL_USER = {
  id: 1,
  fullName: "External E2E User",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

/** Minimal /api/external/trips/:id payload for the post-create redirect. */
function makeTripStub() {
  return {
    trip: {
      id: FAKE_TRIP_ID,
      tripName: "E2E Destination Picker Trip",
      destination: DEST.label,
      startDate: "2026-07-01",
      endDate: "2026-07-05",
      baseCurrency: "LAK",
      exchangeRates: [],
    },
    activities: [],
    expenses: [],
    summary: {
      plannedTotal: 0,
      actualTotal: 0,
      byActivity: [],
      byCategory: [],
    },
  };
}

test.describe("External create-trip: destination picker (web)", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await ctx.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  /**
   * Wire all API mocks and return a getter for the captured POST body so
   * individual tests can assert against the submitted payload.
   */
  async function setupMocks(page: Parameters<typeof signInAs>[0]) {
    let capturedBody: Record<string, unknown> | null = null;

    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(EXTERNAL_USER),
      }),
    );

    await page.route("**/api/external/trips", (route) => {
      if (route.request().method() === "POST") {
        try {
          capturedBody = JSON.parse(
            route.request().postData() ?? "{}",
          ) as Record<string, unknown>;
        } catch {
          capturedBody = null;
        }
        route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ id: FAKE_TRIP_ID }),
        });
        return;
      }
      // GET — trips list used by the sidebar nav
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    });

    await page.route(`**/api/external/trips/${FAKE_TRIP_ID}`, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeTripStub()),
      }),
    );

    return { getCapturedBody: () => capturedBody };
  }

  /** Navigate to the new-trip form and wait for it to be interactive. */
  async function openNewTripForm(page: Parameters<typeof signInAs>[0]) {
    await page.goto("/external/trips/new", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByTestId("select-external-destination"),
    ).toBeVisible({ timeout: 20_000 });
  }

  // ── tests ──────────────────────────────────────────────────────────────────

  test("flag SVG appears inside the Select trigger after picking a destination", async ({
    page,
  }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    const trigger = page.getByTestId("select-external-destination");

    // Before selection the trigger contains only the built-in chevron SVG
    // (the dropdown arrow rendered by SelectTrigger itself).
    await expect(trigger.locator("svg")).toHaveCount(1);

    // Open the dropdown and select Thailand.
    await trigger.click();
    await page.getByRole("option", { name: new RegExp(DEST.labelEn) }).click();

    // After selection the trigger must contain two SVGs: the chevron arrow
    // (always present) plus the flag icon for the selected country.
    await expect(trigger.locator("svg")).toHaveCount(2, { timeout: 5_000 });
  });

  test("faded background flag appears after destination selection", async ({
    page,
  }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    // The faded background flag watermark (aria-hidden wrapper containing the
    // large flag SVG) must not be present until a destination is chosen.
    // Scoped by testid: the page also renders an unrelated decorative
    // aria-hidden background (TravelBackground), so a bare [aria-hidden]
    // locator would be ambiguous.
    const bg = page.getByTestId("flag-watermark").filter({ has: page.locator("svg") });
    await expect(bg).toHaveCount(0);

    // Select the destination.
    await page.getByTestId("select-external-destination").click();
    await page.getByRole("option", { name: new RegExp(DEST.labelEn) }).click();

    // The aria-hidden faded background must now be visible.
    await expect(bg.first()).toBeVisible({ timeout: 5_000 });
  });

  test("submitted payload contains the canonical Lao label string", async ({
    page,
  }) => {
    const { getCapturedBody } = await setupMocks(page);
    await openNewTripForm(page);

    // Fill in the required trip name.
    await page
      .getByTestId("input-external-trip-name")
      .fill("E2E Destination Picker Trip");

    // Pick the destination.
    await page.getByTestId("select-external-destination").click();
    await page.getByRole("option", { name: new RegExp(DEST.labelEn) }).click();

    // Submit the form.
    await page.getByTestId("button-submit-external-trip").click();

    // Wait for the redirect away from the form (trip created successfully).
    await expect(page).toHaveURL(new RegExp(`/external/trips/${FAKE_TRIP_ID}`), {
      timeout: 15_000,
    });

    const body = getCapturedBody();
    expect(body).not.toBeNull();

    // The destination must be the exact Lao label (e.g. "ໄທ (Thailand)"),
    // not an English string ("Thailand") and not just the country code ("TH").
    expect(body!.destination).toBe(DEST.label);
    expect(body!.destination).not.toBe(DEST.labelEn);
    expect(body!.destination).not.toBe(DEST.code);
  });
});
