---
name: travel-background-persistence spec — DOM stamps need SPA navigation
description: DOM-stamp persistence checks must navigate client-side (click nav links); page.goto full reloads destroy the stamp by design.
---

**Rule:** Any e2e check that stamps a DOM node to prove a component is never re-mounted must perform all subsequent navigation client-side — click real nav links (`a[href="…"]:visible`) and `waitForURL` — never `page.goto`, which is a full document reload that rebuilds the DOM and destroys the stamp regardless of app behavior.

**How to apply:** Only the first page load may use `page.goto`. Wait for the nav link to be visible (it renders after the current-user query resolves) before clicking. Admin routes use AdminLayout sidebar anchors; employee routes use TopNav header anchors — both are wouter `<Link>`s rendering plain `<a>` tags, so `a[href="/x"]:visible` works for both.
