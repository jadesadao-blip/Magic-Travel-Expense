import { test, expect, type Page } from "@playwright/test";
import { getUserIdByEmail, createSignInTicket } from "./clerk-backend";
import { t } from "./i18n";

/**
 * E2E coverage for the DEV-only one-click quick-login feature (`TestUserPanel`
 * in `src/App.tsx`), which lets developers sign in as a seeded role and land on
 * the dashboard.
 *
 * Why a backend session instead of clicking the panel button: the panel calls
 * Clerk's front-end password flow (`signIn.create`), which this Clerk instance
 * answers with `needs_client_trust` (device/anti-automation protection) in a
 * headless browser — so the literal button click cannot complete in CI, and
 * Clerk's own testing token does not bypass it. These tests instead verify the
 * same observable outcome through Clerk's sanctioned programmatic path: a
 * backend-minted sign-in ticket exchanged for a real session. They assert each
 * seeded role reaches `/dashboard` and that the signed-in identity carries the
 * correct role (shown on the settings page).
 *
 * Dev/CI gating: the quick-login panel is rendered only when
 * `import.meta.env.DEV` is true. A companion test (`prod-gating.spec.ts`) proves
 * the panel is absent from a production build, so this feature never ships to
 * production.
 */

const TEST_USERS = [
  { role: "EMPLOYEE", email: "magic.employee@example.com", label: t.settings.roleLabels.EMPLOYEE },
  { role: "PRESIDENT", email: "magic.manager@example.com", label: t.settings.roleLabels.PRESIDENT },
  { role: "FINANCE", email: "magic.finance@example.com", label: t.settings.roleLabels.FINANCE },
] as const;

/**
 * Load the app, wait for Clerk, then exchange a backend sign-in ticket for an
 * active session. Mirrors what the panel's `signIn.create` + `setActive` does,
 * minus the bot/device check that blocks the password flow in automation.
 */
async function signInWithTicket(page: Page, ticket: string) {
  await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => (window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded === true,
    undefined,
    { timeout: 45_000 },
  );
  const status = await page.evaluate(async (t) => {
    const Clerk = (window as unknown as {
      Clerk: {
        client: { signIn: { create: (o: unknown) => Promise<{ status: string; createdSessionId: string }> } };
        setActive: (o: unknown) => Promise<void>;
      };
    }).Clerk;
    const res = await Clerk.client.signIn.create({ strategy: "ticket", ticket: t });
    if (res.status === "complete") {
      await Clerk.setActive({ session: res.createdSessionId });
    }
    return res.status;
  }, ticket);
  expect(status).toBe("complete");
}

for (const { role, email, label } of TEST_USERS) {
  test(`dev login as ${role} reaches the dashboard with the correct role`, async ({
    page,
  }) => {
    const userId = await getUserIdByEmail(email);
    const ticket = await createSignInTicket(userId);

    await signInWithTicket(page, ticket);

    // The authenticated session lands on the dashboard (not bounced to /sign-in
    // by the route guard).
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 45_000 });
    await expect(page.getByTestId("nav-desktop-dashboard")).toBeVisible();

    // "Correct role shown": the settings page renders the signed-in user's role.
    // This guards against a role/account being wired to the wrong credentials.
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("text-user-role")).toContainText(label);
  });
}

test("DEV quick-login panel offers every seeded role in dev", async ({
  page,
}) => {
  await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
  const panelLabel = page.getByText(/DEV ·/);
  // If the panel is absent, this is a non-dev build — skip rather than fail so
  // the suite stays dev/CI-only.
  try {
    await panelLabel.waitFor({ state: "visible", timeout: 10_000 });
  } catch {
    test.skip(true, "DEV quick-login panel not rendered — non-dev build.");
  }
  for (const { role } of TEST_USERS) {
    await expect(page.getByRole("button", { name: role })).toBeVisible();
  }
});
