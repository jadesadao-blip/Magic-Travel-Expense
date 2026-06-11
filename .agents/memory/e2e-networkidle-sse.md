---
name: e2e avoid networkidle with SSE
description: waitForLoadState("networkidle") blocks forever when an SSE endpoint is open; wait for specific testid/text elements instead.
---

## Rule
Do NOT use `page.waitForLoadState("networkidle")` in this project's e2e tests.

**Why:** The API server exposes a long-lived SSE endpoint (`GET /api/test-results/stream`) that keeps an HTTP connection open indefinitely. Playwright's "networkidle" condition requires zero open connections for 500 ms — this condition is never met while the SSE stream is active, so the call hangs until the global test timeout kills the test.

**How to apply:** After `page.goto(url, { waitUntil: "domcontentloaded" })`, wait for a specific element that confirms data has loaded:
- For a section that should appear: `await expect(page.getByTestId("...")).toBeVisible({ timeout: 25_000 })`
- For a section that should be absent: first wait for a sibling element that confirms the page state (e.g. `getByText("section heading").first()`), then assert `toBeHidden()` on the absent element.
