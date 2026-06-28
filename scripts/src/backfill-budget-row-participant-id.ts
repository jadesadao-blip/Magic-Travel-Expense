import { and, eq, isNotNull, isNull } from "drizzle-orm";
import {
  db,
  budgetCategoriesTable,
  tripsTable,
} from "@workspace/db";
import { buildParticipantUserIdResolver } from "@workspace/api-server/src/lib/tripData";

/**
 * One-off, idempotent backfill: stamp `budget_categories.participant_user_id` on
 * existing per-person budget rows (per-diem, and per-person flight / visa) whose
 * column is still null because the trip was planned before the column existed.
 *
 * Fresh trips already get this column at PLAN time: budget-row inserts in
 * routes/trips.ts (create + update replaceCategories) call
 * buildParticipantUserIdResolver(participants) to map each row's sub-item name to
 * the owning participant's user id. Read-time attribution
 * (attributeSpendByCategory in tripData.ts) then prefers this stable id over the
 * sub-item name snapshot, so a traveller RENAME no longer re-routes their
 * per-diem onto another row and triggers a false "ເກີນງົບ" / over-budget flag.
 *
 * Older trips keep the column null and still rely on name matching, so they
 * remain rename-fragile. This backfill resolves each null row's
 * participant_user_id from its sub_item against the trip's participant snapshot
 * using the SAME resolver the plan-time path uses, making already-planned trips
 * rename-proof too.
 *
 * The resolver intentionally returns null for rows that don't map to exactly one
 * participant (shared accommodation "Mr A, Mr B", section headers, external
 * guests with no user id, ambiguous duplicate names), so those rows correctly
 * stay null and continue to fall back to name matching.
 *
 * Safe to re-run: only rows with a currently-null participant_user_id are
 * examined, and a row the resolver maps to null is left untouched, so repeated
 * runs converge with no further writes.
 */

export interface BackfillResult {
  tripsProcessed: number;
  rowsExamined: number;
  rowsStamped: number;
  rowsLeftNull: number;
}

export async function backfill(): Promise<BackfillResult> {
  // Trips that have at least one budget row still missing participant_user_id
  // while carrying a sub-item name we could potentially resolve.
  const affectedTrips = await db
    .selectDistinct({ tripId: budgetCategoriesTable.tripId })
    .from(budgetCategoriesTable)
    .where(
      and(
        isNull(budgetCategoriesTable.participantUserId),
        isNotNull(budgetCategoriesTable.subItem),
      ),
    );

  console.log(
    `Found ${affectedTrips.length} trip(s) with un-stamped per-person budget rows.`,
  );

  let tripsProcessed = 0;
  let rowsExamined = 0;
  let rowsStamped = 0;
  let rowsLeftNull = 0;

  for (const { tripId } of affectedTrips) {
    // Trip participant snapshot drives the resolver, exactly like plan time.
    const [tripRow] = await db
      .select({ participants: tripsTable.participants })
      .from(tripsTable)
      .where(eq(tripsTable.id, tripId))
      .limit(1);

    const resolveParticipantUserId = buildParticipantUserIdResolver(
      (tripRow?.participants ?? null) as
        | { userId?: number | null; userName?: string | null }[]
        | null,
    );

    // Budget rows for this trip that are still null and have a sub-item.
    const rows = await db
      .select({
        id: budgetCategoriesTable.id,
        subItem: budgetCategoriesTable.subItem,
      })
      .from(budgetCategoriesTable)
      .where(
        and(
          eq(budgetCategoriesTable.tripId, tripId),
          isNull(budgetCategoriesTable.participantUserId),
          isNotNull(budgetCategoriesTable.subItem),
        ),
      );

    let tripStamped = 0;

    for (const r of rows) {
      rowsExamined += 1;
      const resolved = resolveParticipantUserId(r.subItem);
      if (resolved == null) {
        // Shared / ambiguous / guest row: correctly stays null.
        rowsLeftNull += 1;
        continue;
      }
      await db
        .update(budgetCategoriesTable)
        .set({ participantUserId: resolved })
        .where(eq(budgetCategoriesTable.id, r.id));
      tripStamped += 1;
      rowsStamped += 1;
    }

    if (tripStamped > 0) {
      tripsProcessed += 1;
      console.log(
        `  trip #${tripId}: stamped ${tripStamped} per-person budget row(s) with participant_user_id`,
      );
    }
  }

  return { tripsProcessed, rowsExamined, rowsStamped, rowsLeftNull };
}

async function main() {
  const result = await backfill();
  console.log(
    `\nBackfill complete.\n` +
      `  Trips processed (had stamps): ${result.tripsProcessed}\n` +
      `  Null budget rows examined: ${result.rowsExamined}\n` +
      `  Rows stamped: ${result.rowsStamped}\n` +
      `  Rows left null (shared/guest/ambiguous): ${result.rowsLeftNull}`,
  );
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
