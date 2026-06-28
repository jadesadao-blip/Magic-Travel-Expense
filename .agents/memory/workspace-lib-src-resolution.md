---
name: Artifacts consume workspace lib SRC directly (no project references)
description: Why artifact tsconfigs no longer reference the composite libs, so lib dist drift can no longer break artifact typechecks.
---

# Artifacts consume workspace lib src directly

The artifact tsconfigs (`artifacts/expense-tracker`, `artifacts/expense-tracker-mobile`,
`artifacts/api-server`) **no longer list `references` to the workspace libs**
(`@workspace/api-client-react`, `api-zod`, `db`, `dates`, `perdiem-rules`,
`integrations-gemini-ai`).

Each lib's `package.json` `exports` already points at `./src/index.ts`, and
`tsconfig.base.json` sets `customConditions: ["workspace"]` + `moduleResolution: bundler`.
So with the references gone, a plain `tsc -p tsconfig.json --noEmit` in any artifact
resolves `@workspace/*` straight to the lib **src** `.ts` files. The bundlers (Vite,
esbuild, Metro) already resolved to src too. Nothing consumes the compiled `dist/`.

**Why:** Project references force TypeScript to resolve imports to each lib's compiled
`dist/*.d.ts` and to do a freshness check (TS6305) — so editing lib `src` without
rebuilding `dist` left a stale `dist` that broke dependent artifact typechecks with
confusing "property does not exist" errors. `dist/` is gitignored, so it drifted
constantly. Removing the references makes drift structurally impossible.

**How to apply:**
- After editing any `lib/*/src` (including the generated `api.schemas.ts` / api-zod
  types), you do **NOT** need to rebuild any `dist/`. Artifact typechecks reflect src
  immediately. The old "always run `tsc -p` / `typecheck:libs` after a lib src edit"
  advice is obsolete for artifact typechecks.
- `dist/` is now fully vestigial and is **no longer built by anything**. The lib
  tsconfigs are plain non-emitting type-check projects (`noEmit:true`,
  `incremental:false`, no `composite`/`declaration*`/`outDir`/`rootDir`). `typecheck:libs`
  is now `pnpm -r --filter "./lib/**" --if-present run typecheck` (each lib runs
  `tsc -p tsconfig.json`, emits nothing). Root `tsconfig.json` no longer `references`
  the libs (they aren't composite). Adding a new lib requires giving it a `typecheck`
  script so `typecheck:libs` picks it up.
- Do NOT switch artifact typechecks to `tsc -b`: build mode would make each artifact
  *write* the shared lib `dist/`, and parallel artifact checks (e.g. `check-all`'s
  `pnpm -r --parallel run check`) would race on the same outputs. Plain `tsc -p
  --noEmit` reading src is read-only and race-free.
- The e2e `e2e/shared/buildSharedLibs.js` still runs `tsc -b tsconfig.json` per lib —
  on the now non-composite configs this just type-checks (exit 0, no `dist`, only a
  gitignored `tsbuildinfo`); esbuild bundles the api-server from lib `src`, so the
  pre-build is redundant but harmless.

**Removed guard:** The old `scripts/check-generated-types.mjs` (root `check:generated-types`,
first step of `check-all`) hashed lib `dist/.d.ts(.map)` and exited 1 when it differed. It
false-failed on a fresh checkout because `tsc --build` (root `typecheck:libs`) and the
guard's per-package `tsc -b` emit slightly different `.d.ts.map`. Since artifacts read lib
src (not dist), the guard protected nothing and was deleted; libs are still type-checked
standalone via `typecheck:libs`.
