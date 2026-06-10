---
name: Orval api-zod index.ts conflict
description: Orval regenerates api-zod/src/index.ts on every codegen run, exporting from both generated/api (Zod values) and generated/types (TS types), causing TS2308 ambiguity when new POST/PATCH paths are added.
---

## Rule
After every `orval --config ...` run, patch `lib/api-zod/src/index.ts` to only export from `./generated/api`. Do NOT export `./generated/types` — the Zod schemas already carry TypeScript types via `z.infer<>`.

**Why:** When a new POST/PATCH operation is added to openapi.yaml (e.g. `transitionTripStatus`), orval generates a `TransitionTripStatusBody` Zod schema in `generated/api.ts` AND a TS type `TransitionTripStatusBody` in `generated/types/`. The auto-generated `index.ts` re-exports both, causing TS2308 ambiguity.

**How to apply:** The `lib/api-spec/package.json` codegen script is already patched:
```
"codegen": "orval --config ./orval.config.ts && printf 'export * from \"./generated/api\";\\n' > ../../lib/api-zod/src/index.ts && pnpm -w run typecheck:libs"
```
Never revert this — the printf step is essential. Also: `orval indexFiles: false` does NOT prevent index.ts generation in orval v8.9.1.

## Schema nullable vs undefined
- `nullable: true` on an OpenAPI array field → generated TS type includes `null` (e.g. `TripParticipant[] | null | undefined`).
- Component prop types often expect `undefined`, not `null`. Avoid `nullable: true` on array fields where the server always returns `[] | undefined`. Use no `nullable` + optional field only.
- If `nullable: true` is kept, fix server-side null checks: `!= null` instead of `!== undefined`.
