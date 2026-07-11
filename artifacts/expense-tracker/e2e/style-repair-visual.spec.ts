import { test, expect } from "@playwright/test";
import { signInAs } from "./session";
import { t } from "./i18n";

const EMPLOYEE_EMAIL = "magic.employee@example.com";

test.describe("Style repair visual check", () => {
  test("trips/new date picker calendar renders with sized, aligned day cells", async ({
    page,
  }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    await page.goto("/trips/new", { waitUntil: "domcontentloaded" });
    await expect(page.getByPlaceholder(t.tripNew.tripNamePlaceholder)).toBeVisible({
      timeout: 45_000,
    });

    await page.getByLabel(t.tripNew.pickDate).first().click();

    const calendar = page.locator('[data-slot="calendar"]');
    await expect(calendar).toBeVisible({ timeout: 10_000 });

    const prevButton = page.locator(".rdp-button_previous");
    await expect(prevButton).toBeVisible();
    await page.waitForTimeout(500);

    const navStyle = await prevButton.evaluate((el) => {
      const cs = getComputedStyle(el);
      const rootFontPx = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      return {
        width: parseFloat(cs.width),
        height: parseFloat(cs.height),
        expected: 2.5 * rootFontPx,
      };
    });
    expect(navStyle.width).toBeCloseTo(navStyle.expected, 1);
    expect(navStyle.height).toBeCloseTo(navStyle.expected, 1);

    const dayButtons = page.locator('[data-slot="calendar"] button[data-day]');
    const count = await dayButtons.count();
    expect(count).toBeGreaterThanOrEqual(28);

    const sizes = await dayButtons.evaluateAll((els) =>
      els.map((el) => {
        const cs = getComputedStyle(el);
        return {
          width: parseFloat(cs.width),
          height: parseFloat(cs.height),
          minWidth: cs.minWidth,
        };
      }),
    );
    for (const s of sizes) {
      expect(s.width).toBeGreaterThanOrEqual(navStyle.expected - 1);
      expect(parseFloat(s.minWidth)).toBeCloseTo(navStyle.expected, 1);
      expect(Math.abs(s.width - sizes[0].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(s.height - sizes[0].height)).toBeLessThanOrEqual(1);
    }

    await calendar.screenshot({
      path: "/tmp/style-repair-calendar.png",
    });
  });
});
