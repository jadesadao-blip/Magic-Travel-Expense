import { expect, type Page } from "@playwright/test";
import { getUserIdByEmail, createSignInTicket } from "./clerk-backend";

/**
 * Sign in as a seeded user by exchanging a backend-minted Clerk sign-in ticket
 * for an active session in the browser.
 *
 * Why a backend ticket instead of the password/UI flow: Clerk answers the
 * front-end password flow with `needs_client_trust` (device/anti-automation
 * protection) in a headless browser, so the literal sign-in cannot complete in
 * CI. A backend-issued ticket (strategy "ticket") is Clerk's sanctioned
 * programmatic path and bypasses that check. See `dev-login.spec.ts` for the
 * full rationale.
 */
export async function signInWithTicket(page: Page, ticket: string) {
  await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => (window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded === true,
    undefined,
    { timeout: 90_000 },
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

/** Resolve a seeded user's email to a one-shot sign-in ticket and activate it. */
export async function signInAs(page: Page, email: string) {
  const userId = await getUserIdByEmail(email);
  const ticket = await createSignInTicket(userId);
  await signInWithTicket(page, ticket);
}

/**
 * Sign out the currently active Clerk session, if any.
 * Safe to call when no session is active (no-op in that case).
 */
export async function signOut(page: Page) {
  await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => (window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded === true,
    undefined,
    { timeout: 90_000 },
  );
  await page.evaluate(async () => {
    const Clerk = (window as unknown as {
      Clerk: { signOut?: () => Promise<void> };
    }).Clerk;
    if (Clerk?.signOut) {
      try {
        await Clerk.signOut();
      } catch {
        // Already signed out — ignore.
      }
    }
  });
}
