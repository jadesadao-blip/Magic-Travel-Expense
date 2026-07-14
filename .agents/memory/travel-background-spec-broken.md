---
name: travel-background-persistence spec broken by design
description: The web e2e spec stamps a DOM node then navigates with page.goto(); a full reload can never preserve the stamp.
---

`artifacts/expense-tracker/e2e/travel-background-persistence.spec.ts` (4 tests) fails deterministically and is broken by design, not an app regression.

**Why:** It stamps the TravelBackground container with `data-bg-stamp`, then navigates with `page.goto(route)`. `page.goto` is a full document reload — the entire DOM is rebuilt, so the stamped attribute is always gone regardless of whether TravelBackground stays mounted during SPA navigation. TravelBackground itself IS a single persistent node at the App root (outside the route ErrorBoundary), so the feature is fine.

**How to apply:** Don't chase these 4 failures as an app bug. To fix the spec, navigation must be client-side (click real nav links, or drive wouter's history) so React keeps the document alive. Until then, treat these failures as pre-existing noise in full-suite runs.
