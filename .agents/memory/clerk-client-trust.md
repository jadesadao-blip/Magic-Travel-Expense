---
name: Clerk Client Trust blocks password sign-in for unreachable-email users
description: Why "needs_client_trust not supported yet" happens and why an SDK bump does NOT fix the real goal on Replit-managed Clerk
---

# Clerk Client Trust vs password sign-in (unreachable emails)

`needs_client_trust` is **not** a fixable SDK bug — it is Clerk's **Client Trust**
security feature (credential-stuffing defense), auto-enabled for apps created
after **2025-11-14**, with **no toggle to disable**.

**Behavior:** on a *new device* + valid **password** + **no MFA**, Clerk sends a
one-time code to the user's **email/phone** and requires it (`needs_client_trust`).
It is **per-device** — once verified on a browser/device, that device is trusted and
future logins are password-only (no code). Passwordless methods (OTP, passkeys,
OAuth) are NOT subject to Client Trust; only password sign-in is.

**The crash:** `clerk-js v5` (what `@clerk/clerk-react@5` loads from CDN by default —
it derives the clerk-js major from the React package major, so v5→clerk-js@5 ≈ 5.127.0)
does **not** implement the `needs_client_trust` flow → throws
"needs_client_trust not supported yet". It is handled in **clerk-js v6 (Core 3)**.

**Why an SDK update does NOT solve the stated goal:** upgrading (to `@clerk/react@6`
+ clerk-js@6) only converts the red crash into an email-OTP verification step — which
unreachable-email users still cannot complete. `@clerk/clerk-react` is deprecated and
renamed `@clerk/react` (Core 3); the `clerkJSVersion` prop is removed in Core 3 (pin
via `Clerk={Clerk}` import instead).

**Why it's a dead end on Replit-managed Clerk:** no Clerk dashboard access, and Replit-
managed Clerk does **not** offer end-user **MFA** — so the sanctioned escapes
("enroll MFA/TOTP so Client Trust yields to `needs_second_factor`", or passkeys) are
unavailable. Net: on the managed instance, unreachable-email users cannot complete
password sign-in on a new device.

**Real options:** (1) make at least one code deliverable per device (per-device trust
then sticks); (2) migrate to a self-owned external Clerk app and enable MFA/TOTP or
passkeys for end users (no email needed); password sign-in alone can't bypass Client
Trust anywhere.

**How to re-verify the instance still has it:** the error itself proves the backend
returned `needs_client_trust`; frontend `/v1/environment` does not expose a client-trust
flag directly.

## Resolution: web app migrated to @clerk/react v6 (Core 3)

The web app (`artifacts/expense-tracker`) is now on `@clerk/react` (Core 3), which
loads clerk-js v6 — so `needs_client_trust` no longer crashes; it surfaces the
email-code step instead (the manual human step still can't be bypassed per above).

Core 3 migration facts that bit / are easy to get wrong:
- `@clerk/clerk-react` → `@clerk/react`; `@clerk/themes` dropped (the app's HSL-token
  styling carried the Clerk UI fine without a theme — see expense-tracker-theming).
- `<SignedIn>`/`<SignedOut>` are gone → use `<Show when="signed-in">` / `<Show
  when="signed-out">`. (`Protect` is NOT exported; `Show` is.)
- Custom ticket sign-in: Core 2 `signIn.create({strategy:"ticket",ticket}) +
  setActive({session})` → Core 3 `const {signIn}=useSignIn(); await
  signIn.ticket({ticket}); await signIn.finalize();` (no `isLoaded`/`setActive`).
  Check the returned `{error}` from each call — do NOT read `signIn.status` from the
  captured closure var (SignInFuture identity is unstable across awaits).
- `clerkJSVersion` prop removed in Core 3.
- **Back-compat that saved the e2e suite:** clerk-js v6's *global* `window.Clerk`
  still exposes `Clerk.client.signIn.create({strategy:"ticket"})` + `Clerk.setActive()`,
  so existing e2e helpers (`e2e/session.ts`, `e2e/dev-login.spec.ts`) that drive the
  global (not the React SDK) keep working unchanged. Those tests do NOT cover the React
  `signIn.ticket()+finalize()` path — validate that by clicking the real DEV button.
**Why:** confirmed empirically — clicking the DEV quick-login button on the live app
reached `/dashboard` with clerk-js 6.22.0 loaded, no console errors.
