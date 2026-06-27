---
name: Clerk email-code-only sign-in vs admin-set passwords
description: Why admin-created users can't log in with email+password — tenant uses email_code as the only first factor, password is collected but not a sign-in factor.
---

## Finding
The Replit-managed Clerk tenant (checked via the public `/v1/environment` endpoint, decoded from the publishable key) has:
- `email_address`: `used_for_first_factor: true`, `first_factors: ["email_code"]`
- `password`: `enabled: true, required: true` but `used_for_first_factor: false`, `first_factors: []`

So the ONLY web sign-in first factor is the **email verification code (OTP)**. Entering an email on the `<SignIn>` widget sends a one-time code; it never prompts for a password.

## Consequence
The admin create-user route (`clerkClient.users.createUser({ emailAddress, password })`) sets a real password, but that password is **unusable for login** while password is not a first factor. Admin-created users sign in via the email code sent to their inbox, not the password the admin chose.

**Why this is silent:** the createUser call succeeds and the password is stored — nothing errors. The gap is purely the tenant's sign-in factor config.

## How to apply / fix
Password sign-in is a tenant setting managed in the **Auth pane → Configure tab** (Replit-managed Clerk; not changeable in code, and `searchReplitDocs` confirms the Auth pane is the path). To let admin-created users log in with email+password, enable Password as a sign-in method there. Verify the same in the production tenant — dev (`pk_test`) and prod (`pk_live`) are separate tenants with independent config.

To re-check enabled factors quickly: decode the `pk_test_`/`pk_live_` publishable key's base64 payload to the frontend domain (strip trailing `$`), then GET `https://<domain>/v1/environment` and inspect `user_settings.attributes`.
