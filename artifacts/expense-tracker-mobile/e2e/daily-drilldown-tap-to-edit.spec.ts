import { test, expect } from "@playwright/test";
import { installExpoMetroProxy } from "./metro-proxy";
import { toIso, describeMetroOnly } from "./helpers";
import { todayString } from "@workspace/dates";

/**
 * E2E coverage: tapping an expense row inside the "ສະຫຼຸບຕາມວັນ" day accordion
 * on the mobile Summary screen opens AddExpenseSheet pre-filled with the
 * correct expense description.
 *
 * Surface under test:
 *   artifacts/expense-tracker-mobile/app/(home)/trip/summary.tsx
 *   Expo Metro route: /trip/summary?tripId=…
 *
 * DOM structure (React Native Web rendering of the day accordion):
 *   <section/div aria-label="ສະຫຼຸບຕາມວັນ">
 *     <button role="button" aria-expanded="false">   ← day toggle
 *     …when expanded…
 *     <button role="button" aria-label="ແກ້ໄຂ: {description}">  ← expense row
 *
 * The page is accessed via Metro directly on localhost so navigation is not
 * subject to the expo subdomain routing to the Vite web app.
 * installExpoMetroProxy is still needed to proxy API calls through to the
 * pike.replit.dev domain (adds CORS headers required by Chrome).
 *
 * Auth: magic.employee@example.com — can create trips and add expenses.
 * Seeded trips are deleted in a finally block to keep the database clean.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

const METRO_PORT = process.env.METRO_PORT ?? "8082";
const METRO_ORIGIN = `http://localhost:${METRO_PORT}`;

// ---------------------------------------------------------------------------
// API helpers (Node-side; no CORS constraints)
// ---------------------------------------------------------------------------

async function apiPost<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`POST ${path} failed: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function deleteTrip(token: string, tripId: number): Promise<void> {
  await fetch(`${API_ORIGIN}/api/trips/${tripId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

async function seedTripWithExpense(
  token: string,
  description: string,
): Promise<{ tripId: number }> {
  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Daily Drilldown Tap Edit Mobile E2E ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(0),
    endDate: toIso(1),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  const tripId = trip.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  await apiPost(token, `/api/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description,
    amountPaid: 75_000,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: null,
  });

  return { tripId };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Daily Drilldown Tap to Edit",
  (ctx) => {
    test(
      "mobile summary: tapping an expense row in the expanded day accordion opens AddExpenseSheet pre-filled with the correct description",
      async ({ browser }) => {
        const mobileContext = await browser.newContext({
          ignoreHTTPSErrors: true,
          storageState: ctx.storageStatePath,
        });
        const mobilePage = await mobileContext.newPage();
        await installExpoMetroProxy(mobilePage);

        const description = `Tap edit drill-down ${Date.now()}`;
        const { tripId } = await seedTripWithExpense(ctx.token, description);

        try {
          // Navigate to the Expo summary screen on Metro.
          await mobilePage.goto(
            `${METRO_ORIGIN}/trip/summary?tripId=${tripId}`,
            { waitUntil: "domcontentloaded" },
          );

          // ------------------------------------------------------------------
          // 1. Find the "ສະຫຼຸບຕາມວັນ" section and wait for it to render.
          //    The section has no testID, so locate it by its heading text.
          // ------------------------------------------------------------------
          await expect(
            mobilePage.getByText("ສະຫຼຸບຕາມວັນ"),
            '"ສະຫຼຸບຕາມວັນ" section heading should be visible',
          ).toBeVisible({ timeout: 30_000 });

          // ------------------------------------------------------------------
          // 2. The day toggle buttons have aria-expanded (from accessibilityState).
          //    Find the first collapsed day toggle and click to expand it.
          //    The toggle buttons for the advance-cash section also carry
          //    aria-expanded; filter to the first button after the "ສະຫຼຸບຕາມວັນ"
          //    heading by using the heading text as an anchor.
          // ------------------------------------------------------------------
          // Locate all buttons with aria-expanded="false" and click the first one
          // that follows the day-section heading (day toggles are role="button"
          // with accessibilityState.expanded and accessibilityRole="button").
          const dayToggle = mobilePage
            .locator('button[aria-expanded="false"]')
            .last();
          await expect(
            dayToggle,
            "at least one unexpanded day toggle should be present",
          ).toBeVisible({ timeout: 10_000 });

          await dayToggle.click();

          // After expanding, the expense row should appear.
          await expect(dayToggle).toHaveAttribute("aria-expanded", "true");

          // ------------------------------------------------------------------
          // 3. The expense row button has aria-label="ແກ້ໄຂ: {description}".
          //    Click it to open AddExpenseSheet in edit mode.
          // ------------------------------------------------------------------
          const expenseRow = mobilePage.getByRole("button", {
            name: `ແກ້ໄຂ: ${description}`,
          });
          await expect(
            expenseRow,
            "expense row button with correct aria-label should be visible",
          ).toBeVisible({ timeout: 10_000 });

          await expenseRow.click();

          // ------------------------------------------------------------------
          // 4. AddExpenseSheet must open in edit mode.
          //    Sheet title is "ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ" and description input is
          //    pre-filled with the seeded description.
          // ------------------------------------------------------------------
          await expect(
            mobilePage.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ"),
            'AddExpenseSheet edit title "ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ" should be visible',
          ).toBeVisible({ timeout: 10_000 });

          const descriptionInput = mobilePage.getByTestId(
            "expense-description-input",
          );
          await expect(
            descriptionInput,
            "description input should be visible",
          ).toBeVisible({ timeout: 5_000 });

          await expect(
            descriptionInput,
            "description input should be pre-filled with the seeded description",
          ).toHaveValue(description);
        } finally {
          await deleteTrip(ctx.token, tripId);
          await mobileContext.close();
        }
      },
    );
  },
  {
    email: EMPLOYEE_EMAIL,
    signInUrl: `${METRO_ORIGIN}/sign-in`,
    ignoreHTTPSErrors: true,
    beforeSignIn: installExpoMetroProxy,
  },
);
