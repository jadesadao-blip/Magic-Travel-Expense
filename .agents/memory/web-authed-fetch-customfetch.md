---
name: Web authed API calls must use customFetch
description: Raw fetch("/api/...") in the web app causes intermittent 401s; always use customFetch
---
Rule: any authenticated `/api/...` call in the web expense-tracker must go through `customFetch` from `@workspace/api-client-react`, never raw `fetch`.

**Why:** the Clerk bearer token is attached only by customFetch (via setAuthTokenGetter in App.tsx). Cookie-only auth is flaky → intermittent 401s that surfaced as the "Failed to load traveller data" red banner on trip create/edit (employee list / levels / overseas rates).

**How to apply:** when adding a queryFn/mutation with a hand-written URL, import customFetch (returns parsed JSON, throws ApiError on !ok — never call .json() on its result). Tests that fake global.fetch must return a real `Response` (customFetch reads headers/text()); module-mocked tests need a `customFetch` export in the vi.mock factory. Some raw fetches remain elsewhere (admin pages, advances, expense modals' advance-cash-sub-categories) — candidates for a sweep.
