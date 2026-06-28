import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for the dashboard create-trip CTA → CreateTripModal flow.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "create-trip-modal-clerk-state.json",
);

test.describe("Create trip modal", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("dashboard CTA opens the creation choice modal with all three options", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 45_000 });

    await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 45_000 });

    await page.getByTestId("btn-new-trip").click();

    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("dialog").getByText(t.modalCreateTrip.titleChoice)).toBeVisible();

    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceUploadTitle })).toBeVisible();
    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceTemplateTitle })).toBeVisible();
    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceManualTitle })).toBeVisible();
  });

  test("selecting Manual in the modal navigates to /trips/new", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 45_000 });

    await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 45_000 });
    await page.getByTestId("btn-new-trip").click();

    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: t.modalCreateTrip.choiceManualTitle }).click();

    await page.waitForURL("**/trips/new", { timeout: 45_000 });
    await expect(page.getByPlaceholder(t.tripNew.tripNamePlaceholder)).toBeVisible();
  });

  test("selecting Template shows the template list step", async ({ page }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 45_000 });

    await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 45_000 });
    await page.getByTestId("btn-new-trip").click();

    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: t.modalCreateTrip.choiceTemplateTitle }).click();

    await expect(page.getByRole("dialog")).toContainText(t.modalCreateTrip.titleTemplate);

    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceManualTitle })).not.toBeVisible();
    const hasTemplates = await page.getByText(t.modalCreateTrip.selectArrow).count() > 0;
    if (hasTemplates) {
      await expect(page.getByText(t.modalCreateTrip.selectArrow).first()).toBeVisible();
    } else {
      await expect(page.getByText(t.modalCreateTrip.noTemplates)).toBeVisible();
    }
  });

  test("selecting Upload shows the upload step with a file picker button", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 45_000 });

    await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 45_000 });
    await page.getByTestId("btn-new-trip").click();

    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: t.modalCreateTrip.choiceUploadTitle }).click();

    await expect(page.getByRole("dialog")).toContainText(t.modalCreateTrip.titleUpload);

    const filePickerBtn = page.getByRole("button", { name: t.modalCreateTrip.chooseFile });
    await expect(filePickerBtn).toBeVisible({ timeout: 5_000 });
    await expect(filePickerBtn).toBeEnabled();

    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceManualTitle })).not.toBeVisible();
  });

  test("back button from Template step restores the choice screen", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 45_000 });

    await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 45_000 });
    await page.getByTestId("btn-new-trip").click();

    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: t.modalCreateTrip.choiceTemplateTitle }).click();
    await expect(page.getByRole("dialog")).toContainText(t.modalCreateTrip.titleTemplate);

    const backBtn = page.locator('[role="dialog"] button.left-4');
    await expect(backBtn).toBeVisible({ timeout: 5_000 });
    await backBtn.click();

    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceUploadTitle })).toBeVisible();
    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceTemplateTitle })).toBeVisible();
    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceManualTitle })).toBeVisible();

    await expect(page.getByRole("dialog")).toContainText(t.modalCreateTrip.titleChoice);
  });

  test("back button from Upload step restores the choice screen", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 45_000 });

    await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 45_000 });
    await page.getByTestId("btn-new-trip").click();

    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: t.modalCreateTrip.choiceUploadTitle }).click();
    await expect(page.getByRole("dialog")).toContainText(t.modalCreateTrip.titleUpload);

    const backBtn = page.locator('[role="dialog"] button.left-4');
    await expect(backBtn).toBeVisible({ timeout: 5_000 });
    await backBtn.click();

    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceUploadTitle })).toBeVisible();
    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceTemplateTitle })).toBeVisible();
    await expect(page.getByRole("button", { name: t.modalCreateTrip.choiceManualTitle })).toBeVisible();

    await expect(page.getByRole("dialog")).toContainText(t.modalCreateTrip.titleChoice);
  });
});
