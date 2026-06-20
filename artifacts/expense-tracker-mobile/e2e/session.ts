import { expect, type Page } from "@playwright/test";
import { getUserIdByEmail, createSignInTicket } from "./clerk-backend";

/**
 * Exchange a backend-minted Clerk sign-in ticket for an active session in the
 * mobile Expo web app.
 *
 * Why a backend ticket: driving Clerk's front-end sign-in returns
 * `needs_client_trust` in a headless browser on this Clerk instance, so the
 * literal password form cannot complete in automation. A backend-issued ticket
 * (strategy "ticket") bypasses that check and gives a real session.
 *
 * The mobile app uses @clerk/expo which initialises the Clerk JS SDK on web
 * and exposes window.Clerk in the same way the web app does, so the same
 * ticket exchange approach works.
 */
export async function signInWithTicket(
  page: Page,
  ticket: string,
  signInUrl = "/sign-in",
) {
  await page.goto(signInUrl, { waitUntil: "domcontentloaded" });

  await page.waitForFunction(
    () =>
      (window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded ===
      true,
    undefined,
    { timeout: 30_000 },
  );

  const status = await page.evaluate(async (t) => {
    const Clerk = (
      window as unknown as {
        Clerk: {
          client: {
            signIn: {
              create: (o: unknown) => Promise<{
                status: string;
                createdSessionId: string;
              }>;
            };
          };
          setActive: (o: unknown) => Promise<void>;
        };
      }
    ).Clerk;
    const res = await Clerk.client.signIn.create({
      strategy: "ticket",
      ticket: t,
    });
    if (res.status === "complete") {
      await Clerk.setActive({ session: res.createdSessionId });
    }
    return res.status;
  }, ticket);

  expect(status).toBe("complete");
}

export async function signInAs(
  page: Page,
  email: string,
  signInUrl?: string,
) {
  const userId = await getUserIdByEmail(email);
  const ticket = await createSignInTicket(userId);
  await signInWithTicket(page, ticket, signInUrl);
}

/**
 * Retrieve the active Clerk session JWT for use in server-side API calls.
 * Must be called after signInAs / signInWithTicket.
 */
export async function getClerkToken(page: Page): Promise<string> {
  const token = await page.evaluate(async () => {
    const Clerk = (window as unknown as { Clerk: { session?: { getToken: () => Promise<string> } } }).Clerk;
    if (!Clerk.session) throw new Error("No active Clerk session");
    return Clerk.session.getToken();
  });
  if (!token) throw new Error("Clerk.session.getToken() returned null");
  return token;
}
