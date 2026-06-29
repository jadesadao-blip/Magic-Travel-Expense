import { test, expect, type Page } from "@playwright/test";
import { toIso, describeMetroOnly } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the quick-action buttons (Approve, Reject, Clear) on trip
 * cards in the TripsScreen home page.
 *
 * ## Scenarios
 *
 * ### 1. Manager role — Approve button (SUPER_ADMIN, who is both isManager and
 *    isFinance)
 *    - Seed a SUBMITTED trip via the API.
 *    - Navigate to the home screen.
 *    - Assert the Approve and Reject buttons appear on the trip card
 *      (`btn-approve-trip-{id}`, `btn-reject-trip-{id}`).
 *    - Tap Approve.
 *    - Assert the success toast "ອະນຸມັດແລ້ວ" appears.
 *    - Assert the status badge on the card updates to "ລໍຖ້າສະສາງ" (APPROVED
 *      label in statusLabel()).
 *
 * ### 2. Finance role — Clear button with payment-method sheet
 *    - Seed an APPROVED trip via the API (DRAFT → APPROVED directly, using
 *      SUPER_ADMIN's blanket override).
 *    - Navigate to the home screen.
 *    - Assert the Clear button appears (`btn-clear-trip-{id}`).
 *    - Tap Clear — the AndroidActionSheet slides up (web path, Platform.OS=web).
 *    - Select "ເງິນສົດ" (CASH) from the sheet.
 *    - Assert the success toast "ສະສາງສຳເລັດ" appears.
 *    - Assert the status badge updates to "ສະສາງສຳເລັດ" (CLEARED label).
 *
 * ### 3. Employee role-gate — no action buttons
 *    - Sign in as a plain EMPLOYEE.
 *    - Seed a SUBMITTED trip owned by that employee.
 *    - Navigate to the home screen.
 *    - Assert that neither Approve, Reject, nor Clear buttons are present on
 *      the trip card.
 *
 * ## Auth notes
 *    - SUPER_ADMIN is used for scenarios 1 and 2 because they satisfy both
 *      `isManager` and `isFinance` role gates and can force any status
 *      transition without needing cross-account coordination.
 *    - EMPLOYEE is used for scenario 3 (the default `describeMetroOnly` email).
 *
 * ## testIDs (from artifacts/expense-tracker-mobile/app/(home)/(tabs)/index.tsx)
 *    btn-approve-trip-{id}  — Approve Pressable
 *    btn-reject-trip-{id}   — Reject Pressable
 *    btn-clear-trip-{id}    — Clear Pressable
 *    trip-card-{id}         — TripCard Pressable wrapper
 *    filter-chip-all        — used to confirm the home screen has loaded
 *
 * ## Status text references (index.tsx)
 *    STATUS_LABELS.APPROVED  = "ອະນຸມັດແລ້ວ"   ← toast message after approve
 *    STATUS_LABELS.CLEARED   = "ສະສາງສຳເລັດ"   ← toast message after clear
 *    statusLabel("APPROVED") = "ລໍຖ້າສະສາງ"    ← badge text after approve
 *    statusLabel("CLEARED")  = "ສະສາງສຳເລັດ"   ← badge text after clear
 *
 * Run locally:
 *   E2E_BASE_URL=http://localhost:8082 pnpm --filter @workspace/expense-tracker-mobile test:e2e
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Seed / teardown helpers
// ---------------------------------------------------------------------------

async function seedTrip(
  page: Page,
  token: string,
  tripName: string,
): Promise<number> {
  const today = toIso(0);
  return page.evaluate(
    async ({ token, apiOrigin, tripName, today }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate: today,
          endDate: today,
          baseCurrency: "LAK",
          exchangeRates: [],
          categories: [],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripName, today },
  );
}

async function advanceStatus(
  page: Page,
  token: string,
  tripId: number,
  status: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await page.evaluate(
    async ({ token, apiOrigin, tripId, status, extra }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/status`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status, ...extra }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/status → ${status} failed: ${res.status}`,
        );
    },
    { token, apiOrigin: API_ORIGIN, tripId, status, extra },
  );
}

async function deleteTrip(
  page: Page,
  token: string,
  tripId: number,
): Promise<void> {
  await page.evaluate(
    async ({ token, apiOrigin, tripId }) => {
      await fetch(`${apiOrigin}/api/trips/${tripId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    },
    { token, apiOrigin: API_ORIGIN, tripId },
  );
}

/**
 * Navigate to the Expo home screen and wait for the filter chip bar to render,
 * confirming the TripsScreen has fully mounted.
 */
async function gotoHome(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("filter-chip-all")).toBeVisible({
    timeout: 20_000,
  });
}

// ---------------------------------------------------------------------------
// Suite 1 & 2: SUPER_ADMIN — manager gate (Approve) + finance gate (Clear)
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Quick-action buttons — approval and clear (SUPER_ADMIN)",
  (ctx) => {
    // ------------------------------------------------------------------------
    // Approve button: visible on SUBMITTED trip for manager roles; tapping it
    // fires the mutation, shows the toast, and updates the status badge.
    // ------------------------------------------------------------------------
    test(
      "Approve button is visible on a SUBMITTED trip and transitions status to APPROVED",
      async ({ page }) => {
        const suffix = Date.now();
        const tripId = await seedTrip(
          page,
          ctx.token,
          `QA-Approve-${suffix}`,
        );
        // Advance DRAFT → ACTIVE → SUBMITTED
        await advanceStatus(page, ctx.token, tripId, "ACTIVE");
        await advanceStatus(page, ctx.token, tripId, "SUBMITTED");

        try {
          await gotoHome(page);

          // The trip card must be visible.
          const card = page.getByTestId(`trip-card-${tripId}`);
          await expect(card).toBeVisible({ timeout: 15_000 });

          // Both Approve and Reject buttons must be rendered for a manager role.
          const approveBtn = page.getByTestId(`btn-approve-trip-${tripId}`);
          const rejectBtn = page.getByTestId(`btn-reject-trip-${tripId}`);
          await expect(approveBtn).toBeVisible({ timeout: 10_000 });
          await expect(rejectBtn).toBeVisible({ timeout: 5_000 });

          // Tap Approve.
          await approveBtn.click();

          // Toast "ອະນຸມັດແລ້ວ" (STATUS_LABELS.APPROVED) must appear.
          await expect(page.getByText(t.home.statusLabels.APPROVED)).toBeVisible({
            timeout: 10_000,
          });

          // After the query invalidation re-fetch, the card badge must update.
          // statusLabel("APPROVED") returns "ລໍຖ້າສະສາງ".
          await expect(card.getByText(t.home.cardStatus.approved)).toBeVisible({
            timeout: 15_000,
          });

          // The Approve/Reject buttons must no longer be present (status is
          // now APPROVED, not SUBMITTED, so showApproveReject is false).
          await expect(approveBtn).toBeHidden({ timeout: 5_000 });
        } finally {
          await deleteTrip(page, ctx.token, tripId);
        }
      },
    );

    // ------------------------------------------------------------------------
    // Clear button: visible on APPROVED trip for finance roles; tapping it
    // opens the AndroidActionSheet, selecting a payment method fires the
    // mutation, shows the toast, and updates the status badge.
    // ------------------------------------------------------------------------
    test(
      "Clear button is visible on an APPROVED trip and transitions status to CLEARED after selecting a payment method",
      async ({ page }) => {
        const suffix = Date.now();
        const tripId = await seedTrip(
          page,
          ctx.token,
          `QA-Clear-${suffix}`,
        );
        // SUPER_ADMIN can jump DRAFT → APPROVED in one call.
        await advanceStatus(page, ctx.token, tripId, "APPROVED");

        try {
          await gotoHome(page);

          const card = page.getByTestId(`trip-card-${tripId}`);
          await expect(card).toBeVisible({ timeout: 15_000 });

          // Clear button must be rendered for a finance role.
          const clearBtn = page.getByTestId(`btn-clear-trip-${tripId}`);
          await expect(clearBtn).toBeVisible({ timeout: 10_000 });

          // Approve/Reject buttons must NOT be present (status is APPROVED,
          // not SUBMITTED, so showApproveReject is false).
          await expect(
            page.getByTestId(`btn-approve-trip-${tripId}`),
          ).toBeHidden({ timeout: 5_000 });

          // Tap Clear — AndroidActionSheet slides up (web uses the Android
          // sheet path because Platform.OS==="web" falls through to the else
          // branch in handleClear).
          await clearBtn.click();

          // Pick "ເງິນສົດ" (CASH, index 1).  AndroidActionSheet renders each
          // non-cancel option with accessibilityLabel matching the option string.
          const cashOption = page.getByRole("button", { name: t.home.paymentSheetOptions[1] });
          await expect(cashOption).toBeVisible({ timeout: 10_000 });
          await cashOption.click();

          // Toast "ສະສາງສຳເລັດ" (STATUS_LABELS.CLEARED) must appear.
          await expect(page.getByText(t.home.statusLabels.CLEARED)).toBeVisible({
            timeout: 10_000,
          });

          // After the re-fetch, the status badge must show the CLEARED label.
          // statusLabel("CLEARED") returns "ສະສາງສຳເລັດ" — same string.
          await expect(card.getByText(t.home.cardStatus.cleared)).toBeVisible({
            timeout: 15_000,
          });

          // The Clear button must be gone (status is now CLEARED).
          await expect(clearBtn).toBeHidden({ timeout: 5_000 });
        } finally {
          await deleteTrip(page, ctx.token, tripId);
        }
      },
    );
  },
  { email: SUPER_ADMIN_EMAIL },
);

// ---------------------------------------------------------------------------
// Suite 3: EMPLOYEE — no action buttons visible
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Quick-action buttons — employee sees no action buttons",
  (ctx) => {
    test(
      "Employee: Approve, Reject, and Clear buttons are not rendered on a SUBMITTED trip card",
      async ({ page }) => {
        const suffix = Date.now();
        const tripId = await seedTrip(
          page,
          ctx.token,
          `QA-Employee-${suffix}`,
        );
        // Advance DRAFT → ACTIVE → SUBMITTED so the trip is in the state
        // where manager buttons *would* appear for a privileged role.
        await advanceStatus(page, ctx.token, tripId, "ACTIVE");
        await advanceStatus(page, ctx.token, tripId, "SUBMITTED");

        try {
          await gotoHome(page);

          const card = page.getByTestId(`trip-card-${tripId}`);
          await expect(card).toBeVisible({ timeout: 15_000 });

          // None of the three action buttons may be rendered for an employee.
          await expect(
            page.getByTestId(`btn-approve-trip-${tripId}`),
          ).toBeHidden({ timeout: 5_000 });
          await expect(
            page.getByTestId(`btn-reject-trip-${tripId}`),
          ).toBeHidden({ timeout: 5_000 });
          await expect(
            page.getByTestId(`btn-clear-trip-${tripId}`),
          ).toBeHidden({ timeout: 5_000 });
        } finally {
          await deleteTrip(page, ctx.token, tripId);
        }
      },
    );
  },
  // Uses the default EMPLOYEE email (magic.employee@example.com).
);
