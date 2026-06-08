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
  await expect(page.getByRole("dialog").getByText("ສ້າງແຜນໃໝ່")).toBeVisible();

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

test("selecting Template shows the template list step", async ({ page }) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/dashboard", { timeout: 20_000 });

  await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("btn-new-trip").click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

  // Click the Template ("ໃຊ້ແມ່ແບບ") card.
  await page.getByRole("button", { name: /ໃຊ້ແມ່ແບບ/ }).click();

  // The dialog title should update to the template step heading.
  await expect(page.getByRole("dialog")).toContainText("ເລືອກແມ່ແບບ");

  // The dialog must show either a template row or the empty-state message —
  // either way the original choice cards must no longer be visible.
  await expect(page.getByRole("button", { name: /ປ້ອນຂໍ້ມູນເອງ/ })).not.toBeVisible();
  const hasTemplates = await page.locator('text=ເລືອກ →').count() > 0;
  if (hasTemplates) {
    await expect(page.locator('text=ເລືອກ →').first()).toBeVisible();
  } else {
    await expect(page.getByText("ຍັງບໍ່ມີແມ່ແບບ")).toBeVisible();
  }
});

test("selecting Upload shows the upload step with a file picker button", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/dashboard", { timeout: 20_000 });

  await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("btn-new-trip").click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

  // Click the Upload ("ອັບໂຫຼດໄຟລ໌") card.
  await page.getByRole("button", { name: /ອັບໂຫຼດໄຟລ໌/ }).click();

  // The dialog title should update to the upload step heading.
  await expect(page.getByRole("dialog")).toContainText("ອັບໂຫຼດໄຟລ໌");

  // The file picker button ("ເລືອກໄຟລ໌") must be visible and enabled.
  const filePickerBtn = page.getByRole("button", { name: /ເລືອກໄຟລ໌/ });
  await expect(filePickerBtn).toBeVisible({ timeout: 5_000 });
  await expect(filePickerBtn).toBeEnabled();

  // The original choice cards must no longer be visible.
  await expect(page.getByRole("button", { name: /ປ້ອນຂໍ້ມູນເອງ/ })).not.toBeVisible();
});

test("back button from Template step restores the choice screen", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/dashboard", { timeout: 20_000 });

  await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("btn-new-trip").click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

  // Navigate to the Template step.
  await page.getByRole("button", { name: /ໃຊ້ແມ່ແບບ/ }).click();
  await expect(page.getByRole("dialog")).toContainText("ເລືອກແມ່ແບບ");

  // The back button sits top-left of the dialog (class includes "left-4"),
  // which distinguishes it from the close button (class includes "right-3").
  const backBtn = page.locator('[role="dialog"] button.left-4');
  await expect(backBtn).toBeVisible({ timeout: 5_000 });
  await backBtn.click();

  // All three choice cards must be visible again.
  await expect(page.getByRole("button", { name: /ອັບໂຫຼດໄຟລ໌/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /ໃຊ້ແມ່ແບບ/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /ປ້ອນຂໍ້ມູນເອງ/ })).toBeVisible();

  // The dialog title should revert to the choice step heading.
  await expect(page.getByRole("dialog")).toContainText("ສ້າງແຜນໃໝ່");
});

test("back button from Upload step restores the choice screen", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/dashboard", { timeout: 20_000 });

  await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("btn-new-trip").click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

  // Navigate to the Upload step.
  await page.getByRole("button", { name: /ອັບໂຫຼດໄຟລ໌/ }).click();
  await expect(page.getByRole("dialog")).toContainText("ອັບໂຫຼດໄຟລ໌");

  // The back button sits top-left of the dialog (class includes "left-4"),
  // which distinguishes it from the close button (class includes "right-3").
  const backBtn = page.locator('[role="dialog"] button.left-4');
  await expect(backBtn).toBeVisible({ timeout: 5_000 });
  await backBtn.click();

  // All three choice cards must be visible again.
  await expect(page.getByRole("button", { name: /ອັບໂຫຼດໄຟລ໌/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /ໃຊ້ແມ່ແບບ/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /ປ້ອນຂໍ້ມູນເອງ/ })).toBeVisible();

  // The dialog title should revert to the choice step heading.
  await expect(page.getByRole("dialog")).toContainText("ສ້າງແຜນໃໝ່");
});
