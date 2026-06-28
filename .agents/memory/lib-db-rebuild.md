---
name: lib/db rebuild after schema edits
description: api-server uses TypeScript project references to lib/db dist/; schema source edits don't auto-propagate until dist is rebuilt.
---

## Rule
After editing any file in `lib/db/src/schema/`, always run:
```
cd lib/db && npx tsc -p tsconfig.json
```
before running typechecks on api-server or any other consumer.

**Why:** The api-server `tsconfig.json` has `"references": [{ "path": "../../lib/db" }]`. TypeScript project references resolve against the compiled `dist/*.d.ts` files, NOT the source. Without a rebuild, any new columns added to Drizzle table definitions are invisible to tsc — the inferred `$inferSelect` / `$inferInsert` types stay stale and produce TS2339 "Property does not exist" errors even though the source is correct.

**How to apply:** Any task that edits schema files under `lib/db/src/schema/` must include a rebuild step. The lib/db package has no `build` script in package.json (as of this writing) and `dist/` is gitignored, so NO recursive pnpm command (`pnpm -r run build`/`typecheck`/`check`) ever rebuilds it — only the root `typecheck:libs` (`tsc --build`) or a manual build does. lib/db tsconfig is `composite: true, emitDeclarationOnly: true`, so a plain `cd lib/db && npx tsc -p tsconfig.json` is the wrong invocation (it errors "--force may only be used with --build", and `--build` can no-op on a stale `.tsbuildinfo`). Use `cd lib/db && npx tsc --build --force` to guarantee a clean dist rebuild, then re-run the consumer typecheck.

**Validation gotcha:** Per-package validation steps run `tsc -p` (not `tsc -b`), which does NOT build referenced projects. So `pnpm --filter @workspace/api-server run check` fails with TS6305 "Output file lib/db/dist/*.d.ts has not been built" whenever lib/db dist is missing/stale in the env. This is a pre-existing build-orchestration gap, independent of any single feature; surfacing it during a mobile/web-only task is expected and not caused by that task.

## @workspace/perdiem-rules (same class)
`lib/perdiem-rules` is also a `composite` project-reference package whose
`exports` point at `./src/index.ts` for runtime but whose dist/*.d.ts (gitignored)
is what referencing projects resolve during `tsc --noEmit`. It was extracted
upstream without a build step, so fresh/merged environments fail with TS2307
"Cannot find module '@workspace/perdiem-rules'" until built. scripts/post-merge.sh
now runs `pnpm --filter @workspace/perdiem-rules run build`; if you hit TS2307 for
any @workspace/* lib, build its dist (`pnpm --filter <pkg> run build` or
`cd lib/<pkg> && npx tsc -p tsconfig.json`).
