---
name: Orval codegen wipes hand-maintained generated types
description: Why `pnpm --filter @workspace/api-spec run codegen` breaks the build, and how to add API types safely
---

The `codegen` script (`lib/api-spec/package.json`) runs orval with "clean output folder", which **deletes everything in the generated files that is not derivable from `openapi.yaml`**.

Several types are hand-maintained directly inside the generated files and are NOT in `openapi.yaml`:
PerDiem* (PerDiemRecord/PerDiemSummary/GeneratePerDiemResponse/PerDiemRecordPatch/PerDiemByUser), Pagination, TripsPagination, PaginatedTrips, AdvanceCashRecord, LedgerRow(+Type), TripSettlementPreview, GetSettlementPreview200, AiJob*/ParsePlanJobAccepted, TripCollaborator(+Role), SearchedUser, and the matching hooks in `lib/api-client-react/src/*.ts` (e.g. perDiem.ts).

Running the full codegen wipes all of these → `typecheck:libs` fails with TS2305 "has no exported member".

**Why:** the repo treats orval output as partly hand-edited source, not pure generated output. The generated files in `lib/api-client-react/src/generated/` and `lib/api-zod/src/generated/` are committed and edited by hand.

**How to apply:** To add a field/type for the frontend, do NOT run `pnpm run codegen`. Instead:
1. Edit `openapi.yaml` (for documentation/spec accuracy).
2. Hand-edit `lib/api-client-react/src/generated/api.schemas.ts` (TS types).
3. Hand-edit `lib/api-zod/src/generated/api.ts` (zod schemas).
4. Run `pnpm -w run typecheck:libs` (builds dist for both libs).

If you accidentally ran codegen, `git checkout -- lib/api-client-react/src/generated/api.schemas.ts lib/api-client-react/src/generated/api.ts lib/api-zod/src/generated/api.ts lib/api-zod/src/index.ts` to restore, then hand-edit.

Note: Postgres `numeric` columns serialize as strings from drizzle. The nested `settlement` object on the trip summary is passed through `TripSettlementRecord.parse()` (api-zod manual.ts, uses `zod.coerce.number()`) in the summary route to coerce these to numbers before `GetTripSummaryResponse.parse()`.
