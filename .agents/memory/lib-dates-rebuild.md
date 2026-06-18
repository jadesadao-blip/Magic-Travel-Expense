---
name: lib/dates build requirement
description: New workspace lib packages need pnpm install + tsc build before Vite and TypeScript can resolve them
---

## Rule
After any task agent creates a new `lib/<pkg>` workspace package:
1. Run `pnpm install` at the repo root to link the symlink into node_modules
2. Run `cd lib/<pkg> && npx tsc -p tsconfig.json` to generate the `dist/` declarations

Without step 1, Vite throws "Failed to resolve import @workspace/<pkg>".
Without step 2, `tsc --noEmit` (typecheck watch) throws "Cannot find module @workspace/<pkg>".

**Why:** Task agents run `tsc` in their isolated env during the task, but the merge only brings over source files. The `dist/` folder (declarations) and the pnpm symlink are environment-local and must be regenerated in main after merge.

**How to apply:** After any merge that introduces a new `lib/*` package, run both commands before restarting affected workflows.
