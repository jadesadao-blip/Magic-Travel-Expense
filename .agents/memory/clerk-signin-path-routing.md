---
name: Clerk SignIn path routing can't mount at "/"
description: Why the signed-out home entry redirects to /sign-in instead of rendering the form inline
---

The expense-tracker web `<SignIn>` uses `routing="path"` pinned to `${basePath}/sign-in`
(plus a `/sign-in/*?` route for factor-two / SSO callback sub-routes). Mounting that
same `<SignIn>` at `/` renders only the surrounding branding — the Clerk form silently
does NOT appear, because the component's declared path doesn't match the browser URL.

**Rule:** to make the main page the login page, redirect signed-out `/` → `/sign-in`
(instant, no splash/click), do not try to render `<SignIn routing="path">` directly at `/`.

**Why:** verified visually — inline mount at `/` showed logo+title but a blank gap where
the form should be; redirect to `/sign-in` renders Google + email form correctly.

**How to apply:** `HomeRedirect` in `artifacts/expense-tracker/src/App.tsx` handles
signed-in → `/dashboard`, signed-out → `/sign-in`. The old `pages/landing.tsx` splash
was removed; `SignInPage` already carries the full branding (logo glow, title, tagline).
