---
name: Web authed API calls must use customFetch
description: Raw fetch("/api/...") in the web app causes intermittent 401s; always use customFetch
---
Rule: any authenticated `/api/...` call in the web expense-tracker must go through `customFetch` from `@workspace/api-client-react`, never raw `fetch`.

**Why:** the Clerk bearer token is attached only by customFetch (via setAuthTokenGetter in App.tsx). Cookie-only auth is flaky → intermittent 401s that surfaced as the "Failed to load traveller data" red banner on trip create/edit (employee list / levels / overseas rates).

**How to apply:** when adding a queryFn/mutation with a hand-written URL, import customFetch (returns parsed JSON, throws ApiError on !ok — never call .json() on its result). Tests that fake global.fetch must return a real `Response` (customFetch reads headers/text()); module-mocked tests need a `customFetch` export in the vi.mock factory. Sweep is DONE (Jul 2026): only remaining raw fetches are signed-URL PUT uploads (external URLs) and dev-only TestUserPanel — leave those alone.

Gotchas learned during the sweep: (1) `mockResolvedValue(okResponse(...))` reuses ONE Response instance whose body is single-use — second `.json()` throws and looks like a retry-timing bug; use `mockImplementation(async () => okResponse(...))`. (2) perl double-quoted replacements interpolate `${err.status}` as an empty perl variable, silently producing `` `HTTP ` `` fallbacks — verify template literals after any perl mass-edit. (3) The customFetch wrapper adds microtasks; fake-timer tests asserting fetch counts may need extra `await Promise.resolve()` flushes.
