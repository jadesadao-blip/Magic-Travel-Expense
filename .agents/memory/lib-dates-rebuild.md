---
name: lib/dates build requirement
description: Any lib/* workspace package needs pnpm install + tsc build before Vite and TypeScript can resolve them; also needed whenever new exports are added to an existing lib package
---

## Rule
After any task agent creates a new `lib/<pkg>` workspace package OR adds new exports to an existing one:
1. Run `pnpm install` at the repo root to link the symlink into node_modules (new packages only)
2. Run `cd lib/<pkg> && npx tsc -p tsconfig.json` to generate/update the `dist/` declarations

Without step 1, Vite throws "Failed to resolve import @workspace/<pkg>".
Without step 2, `tsc --noEmit` throws "Cannot find module @workspace/<pkg>" or "Module has no exported member '<name>'".

**Why:** Task agents run `tsc` in their isolated env during the task, but the merge only brings over source files. The `dist/` folder (declarations) is environment-local and must be regenerated in main after merge. Adding new functions to `lib/dates/src/index.ts` without rebuilding dist leaves artifacts importing those symbols with type errors even though the implementation exists.

**How to apply:** After any merge that introduces a new `lib/*` package or adds exports to an existing one, run the tsc build (and pnpm install for new packages) before running checks or restarting workflows.
