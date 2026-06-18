---
name: Web app render crashes → black screen (no ErrorBoundary)
description: expense-tracker web had no ErrorBoundary, so any render throw produced a full black page; now wrapped + null-name guards
---

The expense-tracker web app had **no React ErrorBoundary anywhere** — any uncaught render exception unmounted the whole tree to a black screen (this is exactly how a "page crash" / black screen manifests).

Fix in place: top-level `ErrorBoundary` (artifacts/expense-tracker/src/components/ErrorBoundary.tsx) wraps the page `<Switch>` inside `AppLayout` in `App.tsx`, keyed `resetKey={location}` so it auto-clears on navigation. Shows a Lao error message + reload button instead of black.

**Why:** A freshly-created prod trip black-screened because participant/collaborator `userName` can be **null in prod data**, and trip detail did unguarded `t.name.charAt(0)` / `t.name.replace(...)` / `c.userName.charAt(0)`. Dev seed data always had names, so it never reproduced in dev.

**How to apply:** When rendering names/strings from API rows, assume they can be null — guard `.charAt`/`.replace`/`.toISOString` etc. The ErrorBoundary is the safety net, not a substitute for guards. If a prod-only crash can't be reproduced, the boundary's displayed `error.message` will reveal it.
