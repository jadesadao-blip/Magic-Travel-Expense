/**
 * Regression: opening "Edit plan" on a trip must keep the saved destination
 * visible in the destination Select.
 *
 * The unit test (new.edit-destination-prefill.test.tsx) mocks the Radix
 * Select, so it can't catch the real-browser failure this spec exists for:
 * Radix's SelectValue did not refresh its display text when edit-mode prefill
 * set `selectedDest` programmatically while swapping the item list
 * (domestic ⇄ international) in the same effect — the trigger kept showing
 * the placeholder even though the value/state was correctly restored.
 * Fixed by keying the Select on destType (remount re-registers items with the
 * value present at mount). Covers both an international country and a
 * domestic province.
 */
import { test, expect } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch } from "./helpers";
import { DESTINATION_LIST } from "../src/constants/destinations";
import { LAO_PROVINCES } from "../src/constants/laoProvinces";
import { t } from "./i18n";

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const SINGAPORE = DESTINATION_LIST.find((d) => d.code === "SG")!.label;
const VIENTIANE = LAO_PROVINCES[0];

for (const [label, dest, expected] of [
  ["international", SINGAPORE, "Singapore"],
  ["domestic", VIENTIANE, VIENTIANE],
] as const)
test(`${label} destination survives opening edit mode`, async ({ page }) => {
  test.setTimeout(90_000);
  await signInAs(page, EMPLOYEE_EMAIL);
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName: `Repro SG ${Date.now()}`,
    destination: dest,
    startDate: "2026-07-16",
    endDate: "2026-07-20",
    baseCurrency: "LAK",
    exchangeRates: [{ currency: "USD", rate: 16500 }],
    categories: [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
  });
  expect(res.status).toBe(201);
  const tripId = res.json!.id;
  try {
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Repro SG").first()).toBeVisible({ timeout: 30_000 });
    await page.locator('button[aria-haspopup="menu"]').last().click();
    await page.getByRole("menuitem", { name: t.tripDetail.editPlan }).click();
    await page.waitForURL("**/trips/new", { timeout: 15_000 });
    await page.waitForTimeout(2500);
    const prefillDest = await page.evaluate(() => {
      const raw = sessionStorage.getItem("trip_prefill");
      return raw ? JSON.parse(raw).destination : null;
    });
    console.log("PREFILL DESTINATION:", JSON.stringify(prefillDest));
    const triggers = await page.locator("button[data-slot], [role=combobox]").allTextContents();
    console.log("COMBOBOX TEXTS:", JSON.stringify(triggers));
    expect(triggers.join(" ")).toContain(expected);
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});
