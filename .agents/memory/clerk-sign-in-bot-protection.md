---
name: Clerk bot protection blocks UI sign-in; use sign-in tokens for one-click/auto login
description: Why Clerk's <SignIn> UI and password signIn.create() can't be automated, and the working alternative (server-minted sign-in token + ticket strategy).
---

Clerk dev instances wrap sign-in in Cloudflare Turnstile bot protection.

**What does NOT work for programmatic / one-click login:**
- Driving the `<SignIn>` widget (DOM auto-fill + clicking "Continue"): fields fill
  but submit is silently blocked — no error, no spinner. Fails for Playwright AND,
  per real-browser screenshots, even for a human inside the Replit preview iframe.
- `useSignIn().signIn.create({ identifier, password })`: fails with
  `needs_client_trust` in the preview. Same root cause (client trust / bot protection).

**What DOES work — server-issued sign-in token ("ticket"):**
- Backend (has CLERK_SECRET_KEY): `clerkClient.signInTokens.createSignInToken({ userId, expiresInSeconds })`.
- Frontend: `signIn.create({ strategy: "ticket", ticket })` → `setActive({ session: createdSessionId })` → navigate.
- The token is server-trusted, so it bypasses Turnstile/CAPTCHA entirely. Works in
  the preview iframe AND under Playwright (an e2e `runTest` clicking the real button
  reached /dashboard). No password, no UI form needed — callable from any page.

**Why:** Turnstile gates the credential/UI flow, not server-minted tokens. Tickets are
the supported impersonation/auto-login path.

**How to apply:**
- For a DEV one-click login, expose a DEV-ONLY backend endpoint that mints a ticket
  for a fixed role→email map (never an arbitrary email), then redeem it on the client.
- Gate auth-bypass dev routes DEFAULT-OFF: require a positive `NODE_ENV === "development"`
  (plus `REPLIT_DEPLOYMENT !== "1"`), not merely `!== "production"`, so an unset
  NODE_ENV can't expose them. Add the same check inside the handler (defense in depth).
- For testing other auth-gated flows generally, `runTest({ testClerkAuth: true })` with a
  `[Clerk Auth] Sign in as {...}` step also works. Never write test steps that type into
  Clerk's sign-in/sign-up UI — they hang.
