import { test, expect } from "@playwright/test";
import { signInAs } from "./session";

/**
 * E2E coverage for the dashboard create-trip CTA → CreateTripModal flow.
 *
 * The "ສ້າງແຜນເດີນທາງໃໝ່" button no longer navigates directly to /trips/new;
 * it opens a selection modal with three options (Upload, Template, Manual).
 * These tests guard against a silent regression to direct navigation.
 *
 * Auth uses the backend-ticket path (signInAs) for the same reason as other
 * suites: Clerk's front-end password flow returns needs_client_trust in a
 * headless browser and cannot complete in CI.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

test("dashboard CTA opens the creation choice modal with all three options", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/dashboard", { timeout: 20_000 });

  // Wait for the dashboard to finish loading (skeleton is replaced by real content).
  await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 20_000 });

  await page.getByTestId("btn-new-trip").click();

  // The modal should open and show the three choice cards.
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("ສ້າງລາຍການໃໝ່")).toBeVisible();

  await expect(page.getByRole("button", { name: /ອັບໂຫຼດໄຟລ໌/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /ໃຊ້ແມ່ແບບ/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /ປ້ອນຂໍ້ມູນເອງ/ })).toBeVisible();
});

test("selecting Manual in the modal navigates to /trips/new", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/dashboard", { timeout: 20_000 });

  await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("btn-new-trip").click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

  // Click the Manual ("ປ້ອນຂໍ້ມູນເອງ") card.
  await page.getByRole("button", { name: /ປ້ອນຂໍ້ມູນເອງ/ }).click();

  // The modal should close and the app should navigate to /trips/new.
  await page.waitForURL("**/trips/new", { timeout: 20_000 });
  await expect(page.getByPlaceholder("ເຊັ່ນ: ໄປວຽກຫຼວງພະບາງ")).toBeVisible();
});
