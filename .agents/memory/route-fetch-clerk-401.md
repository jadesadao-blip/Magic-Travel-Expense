---
name: Playwright route.fetch() vs Clerk cookie auth
description: Why delaying e2e API responses must use delay-then-continue, never route.fetch()+fulfill(), in the Clerk-authed web app
---

The rule: to add artificial latency to an API call in a web e2e test, pause BEFORE `route.continue()`:

```ts
await page.route("**/api/trips**", async (route) => {
  await new Promise((r) => setTimeout(r, 1000));
  await route.continue();
});
```

Never use `route.fetch()` + `route.fulfill({ response })` for cookie-authed endpoints.

**Why:** `route.fetch()` replays the request from Playwright's request context, which races Clerk's `__session` cookie rotation — the replay intermittently carries a stale JWT and gets a 401 (server rejects in ~1-2 ms) even though the browser's own request would succeed. The app's query config never retries 4xx, so the page lands on the load-failure state and the test fails on "heading not found". This was the root cause of the disabled refresh-indicator list-page specs.

**How to apply:** any spec that needs a slow response (spinner/in-flight assertions) on `/api/*` should delay-then-continue; delaying the request keeps `isFetching` true the whole time, which is all the spinner tests need. Related: the trips-list header spinner is only observable because `useTrips` sets `placeholderData: keepPreviousData` — without it every queryKey change (tab/search/pagination) drops to the skeleton (no h1) and the spinner can never render; a spinner-on-initial-load assertion is fundamentally impossible (skeleton has no heading).
