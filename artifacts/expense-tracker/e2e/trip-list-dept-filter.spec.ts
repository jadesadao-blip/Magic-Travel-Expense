import { test, expect } from "@playwright/test";
import { signInAs, signOut } from "./session";
import { apiFetch, toIso } from "./helpers";

/**
 * E2E coverage for the department text-box filter on the web trips list page
 * (/trips).  The input is only rendered for users with `canSeeAll` (ADMIN and
 * above).
 *
 * Control under test (list.tsx):
 *   data-testid="input-dept-filter"  — debounced free-text department filter
 *
 * The server-side `department` parameter is matched with an exact `eq` against
 * the trip owner's `users.department` column (MANAGER+ only; ignored for
 * EMPLOYEE role).
 *
 * Seeding strategy
 * ----------------
 *   We need two trips owned by users in *different* departments so we can
 *   assert the filter isolates each one.
 *
 *   1. Sign in as EMPLOYEE; set their department to "Dept-Engineering-{ts}";
 *      create trip B (owned by the employee).
 *   2. Sign in as ADMIN; set their department to "Dept-Finance-{ts}"; create
 *      trip A (owned by the admin).
 *   3. As ADMIN (canSeeAll) navigate to /trips and exercise the filter.
 *
 *   Cleanup: ADMIN deletes trip A (they own it).  Then we re-sign as EMPLOYEE
 *   and delete trip B (DELETE /trips/:id is owner-only; ADMIN cannot delete
 *   another user's trip — only SUPER_ADMIN can).
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.
 */

const ADMIN_EMAIL    = "magic.admin@example.com";
const EMPLOYEE_EMAIL = "magic.employee@example.com";

interface TripJson {
  id: number;
}

async function seedTrip(
  page: Parameters<typeof apiFetch>[0],
  name: string,
): Promise<number> {
  const today = toIso(0);
  const res = await apiFetch<TripJson>(page, "POST", "/trips", {
    tripName: name,
    destination: "Vientiane",
    startDate: today,
    endDate: today,
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  if (res.status !== 201)
    throw new Error(
      `POST /api/trips failed (${res.status}): ${JSON.stringify(res.json)}`,
    );
  return res.json!.id;
}

async function deleteTrip(
  page: Parameters<typeof apiFetch>[0],
  tripId: number,
): Promise<void> {
  await apiFetch(page, "DELETE", `/trips/${tripId}`);
}

async function setDepartment(
  page: Parameters<typeof apiFetch>[0],
  department: string,
): Promise<void> {
  const res = await apiFetch(page, "PATCH", "/me", { department });
  if (res.status !== 200)
    throw new Error(
      `PATCH /api/me failed (${res.status}): ${JSON.stringify(res.json)}`,
    );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("Trip list — department filter", () => {
  test("department filter shows only trips whose owner belongs to the typed department", async ({
    page,
  }) => {
    const ts = Date.now();
    const adminDept    = `Dept-Finance-${ts}`;
    const employeeDept = `Dept-Engineering-${ts}`;

    // ── Seed: employee trip ─────────────────────────────────────────────────
    await signInAs(page, EMPLOYEE_EMAIL);
    await setDepartment(page, employeeDept);
    const employeeTripId = await seedTrip(
      page,
      `DeptFilter-Employee-${ts}`,
    );

    // ── Seed: admin trip ────────────────────────────────────────────────────
    await signOut(page);
    await signInAs(page, ADMIN_EMAIL);
    await setDepartment(page, adminDept);
    const adminTripId = await seedTrip(page, `DeptFilter-Admin-${ts}`);

    // Ensure admin profile is complete (bypasses onboarding gate).
    await apiFetch(page, "PATCH", "/me", {
      fullName: "ທົດສອບ ຜູ້ດູແລ",
      department: adminDept,
    });

    try {
      // ── Navigate to trips list ─────────────────────────────────────────────
      await page.goto("/trips", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("filter-chip-all")).toBeVisible({
        timeout: 20_000,
      });

      const deptInput = page.getByTestId("input-dept-filter");
      await expect(deptInput).toBeVisible({ timeout: 10_000 });

      // ── Filter by ADMIN's department ────────────────────────────────────────
      await deptInput.fill(adminDept);

      await expect(
        page.getByTestId(`trip-card-${adminTripId}`),
      ).toBeVisible({ timeout: 10_000 });
      await expect(
        page.getByTestId(`trip-card-${employeeTripId}`),
      ).toBeHidden({ timeout: 5_000 });

      // ── Clear and filter by EMPLOYEE's department ──────────────────────────
      await deptInput.fill("");
      // Wait briefly for the cleared filter to rehydrate the full list.
      await expect(
        page.getByTestId(`trip-card-${adminTripId}`),
      ).toBeVisible({ timeout: 10_000 });

      await deptInput.fill(employeeDept);

      await expect(
        page.getByTestId(`trip-card-${employeeTripId}`),
      ).toBeVisible({ timeout: 10_000 });
      await expect(
        page.getByTestId(`trip-card-${adminTripId}`),
      ).toBeHidden({ timeout: 5_000 });
    } finally {
      // ── Cleanup: admin deletes their own trip ──────────────────────────────
      await deleteTrip(page, adminTripId);

      // ── Cleanup: employee deletes their own trip ───────────────────────────
      // DELETE /trips/:id is restricted to owner or SUPER_ADMIN.
      // Sign out of admin, then sign in as employee on the same page.
      await signOut(page);
      await signInAs(page, EMPLOYEE_EMAIL);
      await deleteTrip(page, employeeTripId);
    }
  });
});
