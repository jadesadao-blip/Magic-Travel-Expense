---
name: Replit-managed Clerk session lifetime
description: Session duration is not configurable on Replit-managed Clerk; forgot-password comes free with the <SignIn> password flow.
---

Replit-managed Clerk exposes no way to change session lifetime — not in the Auth pane, not via searchReplitDocs, and Clerk's Backend API has no instance endpoint for it (dashboard-only, and there is no dashboard access for managed tenants). Sessions run on Clerk defaults (~7-day max lifetime).

**Why:** A task asked for ~30-day sessions; after checking the clerk-auth skill, Replit docs, and Clerk BAPI, the only honest outcome was to report it as a platform limitation rather than fake it in code.

**How to apply:** If a task asks for custom session duration / "remember me" tuning on this project, report the limitation up front instead of searching again. Forgot-password needs no work: Clerk's `<SignIn>` shows it on the password step automatically when password auth is enabled.
