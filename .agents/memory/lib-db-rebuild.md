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

**How to apply:** Any task that edits schema files under `lib/db/src/schema/` must include a rebuild step. The lib/db package has no `build` script in package.json (as of this writing); use `npx tsc` directly. The command exits silently on success and prints errors on failure.
