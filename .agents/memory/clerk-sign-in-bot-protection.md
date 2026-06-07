---
name: Clerk sign-in bot protection blocks automated UI login
description: Why Clerk password sign-in via the <SignIn> UI can never be driven by Playwright/automation, and how to test/auto-login instead.
---

Clerk dev instances wrap the `<SignIn>` form in Cloudflare Turnstile bot
protection. Any **automated browser** (Playwright, the testing skill's `runTest`)
is detected and its submit is **silently blocked** — the form just sits there with
fields filled, no error, no spinner, no visible CAPTCHA. This happens for BOTH
real keystroke typing in the test AND DOM auto-fill — it is NOT a form-filling bug.
It also fails at top-level (not just inside the Replit preview iframe).

**Why:** Turnstile passes invisibly for genuine humans but flags automation. So a
real developer clicking a button in a real browser completes login; a Playwright
test on the same flow never can.

**How to apply:**
- To verify auth-gated flows in tests, pass `testClerkAuth: true` to `runTest` and
  use a `[Clerk Auth] Sign in as {firstName, lastName, email}` step (programmatic,
  bypasses Clerk UI). Do NOT write test steps that type into / click Clerk's
  sign-in/sign-up UI — they will always hang. (See testing skill `clerk-auth.md`.)
- A DEV "one-click login" panel that fills email+password and clicks Clerk's
  "Continue" works for real humans only; it cannot be e2e-validated through the
  Clerk UI. Verify the DOM layer (both fields filled + Continue clicked) and trust
  the human path. Don't keep chasing "submit didn't fire" as a code bug.
- Earlier dead end: programmatic `useSignIn().signIn.create({identifier,password})`
  fails with `needs_client_trust` in the preview — same root cause (client trust /
  bot protection). Driving the real `<SignIn>` widget is the supported path.
