---
name: Mobile landing/login unit tests track the in-app Clerk flow
description: Why the expense-tracker-mobile index/gating unit tests break and how they must be shaped
---

The Expo landing screen (`app/index.tsx`) signs in **in-app** via Clerk
`useSignIn()` → `signIn.password({emailAddress,password})` → `signIn.finalize()`
(plus `needs_client_trust` email-code MFA and a `__DEV__` ticket-based dev-login).
It no longer redirects to the web app via `Linking.openURL`.

**Rule:** any unit test that renders `app/index.tsx` MUST mock `@clerk/expo` with
`useAuth`, `useClerk`, AND `useSignIn` (returns `{ signIn, fetchStatus }`), and mock
`expo-router` with both `Redirect` and `useRouter`. Missing `useSignIn` throws
"(0 , _expo.useSignIn) is not a function" at render.

**Sign-in route is `/`** (the root `index.tsx`); there is no `/(auth)/sign-in`.
The `(home)/_layout.tsx` unauthenticated redirect target is `"/"`, so gating tests
must assert `"/"`, not `/(auth)/sign-in`.

**Why:** the landing screen was fully rewritten during the native redesign but its
tests weren't updated, leaving stale `Linking.openURL` assertions and a stale
sign-in-route assertion. jest-expo already handles reanimated/i18n/asset imports, so
the only mock gaps to add are the Clerk/router hooks above.
