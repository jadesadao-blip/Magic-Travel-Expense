# [Project name]

[![CI](https://github.com/YOUR_ORG/YOUR_REPO/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/YOUR_ORG/YOUR_REPO/actions/workflows/ci.yml)

_Replace the heading above with the project's name, and this line with one sentence describing what this app does for users._

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Running e2e tests

### Web app (`artifacts/expense-tracker/e2e/`)

#### One-liner (fresh clone / clean environment)

```bash
# From a fresh clone, this single command does everything:
#   1. Installs all workspace dependencies (pnpm install)
#   2. Installs the Playwright Chromium browser
#   3. Seeds the test users into Clerk + the app DB
#   4. Builds shared libs + the API server (via globalSetup)
#   5. Starts the API server and Vite dev server
#   6. Runs the full Playwright suite
pnpm run e2e
```

#### Step-by-step (incremental / already seeded)

```bash
# Install the Playwright Chromium browser (once per environment / after Playwright upgrades)
pnpm --filter @workspace/expense-tracker run playwright:install

# Seed test users (once, or after --reset to restore the known-good password)
pnpm run dev:seed

# Run the suite — builds and starts servers automatically via globalSetup + webServer
pnpm --filter @workspace/expense-tracker run test:e2e
```

### Mobile app (`artifacts/expense-tracker-mobile/e2e/`)

#### One-liner (fresh clone / clean environment)

```bash
# From a fresh clone, this single command does everything:
#   1. Installs all workspace dependencies (pnpm install)
#   2. Installs the Playwright Chromium browser
#   3. Seeds the test users into Clerk + the app DB
#   4. Builds shared libs + the API server (via globalSetup)
#   5. Starts the API server and Vite dev server (mobile suite runs against the web app)
#   6. Runs the full mobile Playwright suite
pnpm run e2e:mobile
```

#### Step-by-step (incremental / already seeded)

```bash
# Install the Playwright Chromium browser (once per environment / after Playwright upgrades)
pnpm --filter @workspace/expense-tracker-mobile run playwright:install

# Seed test users (once, or after --reset to restore the known-good password)
pnpm run dev:seed

# Run the suite — builds and starts servers automatically via globalSetup + webServer
pnpm --filter @workspace/expense-tracker-mobile run test:e2e:ci
```

**NixOS note:** `playwright.config.ts` auto-detects the Nix-installed system Chromium
(`chromium-browser` / `chromium`) and prefers it over Playwright's downloaded binary.
On NixOS the downloaded binary is broken (missing shared libs), so the system one is
used when available. `playwright:install` still runs so the binary is present as a
fallback on non-NixOS environments (CI, local Mac/Linux, etc.).

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
