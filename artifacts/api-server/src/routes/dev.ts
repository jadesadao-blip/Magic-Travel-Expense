/**
 * DEV-ONLY routes — mounted only when NODE_ENV !== "production"
 * (see routes/index.ts). Never relied upon in production.
 *
 * One-click test login: Clerk's bot/CAPTCHA protection silently blocks
 * programmatic password sign-in (`needs_client_trust`) and even real
 * submissions inside the Replit preview iframe. A server-issued sign-in token
 * ("ticket") is trusted by Clerk, so the frontend can redeem it with
 * `signIn.create({ strategy: "ticket", ticket })` and land on the dashboard in
 * a single click — no password, no CAPTCHA.
 */
import { Router, type IRouter } from "express";
import { clerkClient } from "@clerk/express";

/**
 * Default-OFF gate for the auth-bypass dev routes. We require a POSITIVE
 * development signal rather than merely "not production", so an unset or
 * misconfigured NODE_ENV can never accidentally expose this endpoint. The
 * Replit deployment marker is an extra belt-and-braces guard.
 */
export function devLoginEnabled(): boolean {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.REPLIT_DEPLOYMENT !== "1"
  );
}

const router: IRouter = Router();

// Only the three seeded test users may be impersonated (see
// scripts/src/seed-test-users.ts). Roles map to fixed, known emails so this
// endpoint can never mint a token for an arbitrary account.
const ROLE_EMAILS: Record<string, string> = {
  EMPLOYEE: "magic.employee@example.com",
  MANAGER: "magic.manager@example.com",
  PRESIDENT: "magic.manager@example.com",
  FINANCE: "magic.finance@example.com",
  ADMIN: "magic.admin@example.com",
  SUPER_ADMIN: "magic.superadmin@example.com",
  EXTERNAL: "magic.external@example.com",
};

router.post("/dev/sign-in-ticket", async (req, res): Promise<void> => {
  // Defense in depth: refuse even if the route is somehow mounted outside dev.
  if (!devLoginEnabled()) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const role = String(req.body?.role ?? "").toUpperCase();
  const email = ROLE_EMAILS[role];
  if (!email) {
    res.status(400).json({ error: "Unknown test role" });
    return;
  }

  try {
    const list = await clerkClient.users.getUserList({ emailAddress: [email] });
    const user = list.data[0];
    if (!user) {
      res.status(404).json({
        error: `Test user not seeded: ${email}. Run: pnpm --filter @workspace/scripts run seed-test-users`,
      });
      return;
    }

    const signInToken = await clerkClient.signInTokens.createSignInToken({
      userId: user.id,
      expiresInSeconds: 60,
    });

    res.json({ ticket: signInToken.token });
  } catch (error) {
    req.log.error({ err: error }, "Failed to create dev sign-in ticket");
    res.status(500).json({ error: "Failed to create sign-in ticket" });
  }
});

export default router;
