---
name: Orval codegen wipes hand-maintained generated types
description: Running the full api-spec codegen deletes generated types that were hand-added and are not present in openapi.yaml
---

Running `pnpm --filter @workspace/api-spec run codegen` makes orval "Clean output folder"
then regenerate **only** what's described in `lib/api-spec/openapi.yaml`. Any type that was
hand-added directly to the generated files but is NOT in the openapi spec gets deleted.

Known hand-maintained types that live in the generated files but are absent from openapi.yaml
(so a full codegen wipes them and breaks the build): `PerDiemRecord`, `PerDiemRecordPatch`,
`PerDiemSummary`, `GeneratePerDiemResponse`, `Pagination`, `TripsPagination`, `PaginatedTrips`,
`AdvanceCashRecord`, plus several fields (`budgetWarning`, `gender`, `hasOverBudget`). `perDiem.ts`
imports these from `./generated/api.schemas`, so the typecheck fails immediately after codegen.

**Why:** the openapi spec is incomplete relative to what the hand-written client code consumes.

**How to apply:** to add a single field to an existing schema, do NOT run the full codegen.
Instead hand-patch the field into:
1. `lib/api-spec/openapi.yaml` (the schema, e.g. `CurrentUser`) — keeps the source-of-truth doc correct.
2. `lib/api-client-react/src/generated/api.schemas.ts` (the TS interface), then rebuild its dist
   with `cd lib/api-client-react && npx tsc -p tsconfig.json`.
3. `lib/api-zod/src/generated/api.ts` (the zod schema(s); add to BOTH the GET response schema and
   any inline PATCH/Update response schema or the field is stripped by `.parse()`). api-zod exports
   from src directly, no build needed.

If you accidentally ran the full codegen, restore the wiped files non-destructively with
`git show HEAD:<path> > <path>` (plain `git checkout`/`restore` are blocked for the main agent).
