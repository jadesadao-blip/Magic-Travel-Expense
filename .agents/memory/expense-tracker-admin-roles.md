---
name: Expense-tracker admin role tiers (ADMIN vs SUPER_ADMIN)
description: Why SUPER_ADMIN-only gates silently break in production, and that ADMIN is the effective top role.
---

# Admin role tiers: ADMIN is the effective top role in production

Production deployment has **only ADMIN users and zero SUPER_ADMIN users**, and **no super admin can be created through the app UI** (assigning the SUPER_ADMIN role requires already being a SUPER_ADMIN — a chicken-and-egg lock). So the entire SUPER_ADMIN tier is unreachable in production.

**Consequence:** any feature gated to `roles: ["SUPER_ADMIN"]` (frontend nav in `config/adminNavItems.ts`, page-level role checks, or backend `requireSuperAdmin` guards) is **permanently invisible / non-functional in production**, even though it works in dev (where you log in as a seeded super admin). This presents to the non-technical user as "feature exists in dev but missing/broken in production" and gets mis-diagnosed as a build/cache problem.

**Why:** Symptom reported as "Master Data sidebar menu items missing in production." Real cause was the 4 master-data nav items (categories, templates, Per Diem allowances, company-settings) gated to SUPER_ADMIN-only while the prod user is ADMIN.

**How to apply:** Treat **ADMIN as the top admin role**. New admin features (nav items, page guards, API route guards) should use `["ADMIN", "SUPER_ADMIN"]` / `requireAdminOrSuperAdmin`, not SUPER_ADMIN-only, unless the user explicitly wants a tier nobody can currently reach. Keep the three layers consistent: nav `roles` (adminNavItems.ts) ↔ page-level role check (pages/admin/*.tsx) ↔ backend guard (routes/*.ts). Drift between them = broken access (visible menu → 403 page, or hidden menu → unusable feature).

## ADMIN/SUPER_ADMIN are BOTH manager and finance — single-status action queues undercount

ADMIN and SUPER_ADMIN satisfy **both** `isManager` (acts on SUBMITTED trips) and `isFinance` (acts on APPROVED trips). A one-status ternary like `isManager ? "SUBMITTED" : isFinance ? "APPROVED" : undefined` resolves manager-first, so these dual-role users only ever see/count the SUBMITTED queue and silently miss APPROVED work awaiting clearance.

**Why:** The mobile "ລໍຖ້າ" (waiting) action-queue tab + its pending-count badge undercounted for ADMIN because of exactly this manager-first ternary.

**How to apply:** For any "needs my action" list/badge, derive `wantsSubmitted = isManager` and `wantsApproved = isFinance` independently, run **one query per actionable status** (enabled-gated), and merge/sum the results (dedupe trips by id). Drive per-item CTA copy off `item.status`, not the user's role.
