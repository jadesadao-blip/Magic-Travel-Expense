import { and, eq, isNotNull, isNull } from "drizzle-orm";
import {
  db,
  budgetCategoriesTable,
  tripsTable,
} from "@workspace/db";
import { buildParticipantUserIdResolver } from "@workspace/api-server/src/lib/tripData";
import { sectionIndexOf } from "@workspace/api-server/src/lib/reportModel";

/**
 * One-off, idempotent backfill: stamp `budget_categories.participant_user_id` on
 * existing per-person FLIGHT (section I, ຄ່າປີ້ຍົນ) and VISA (section IV, ວີຊ່າ)
 * budget rows whose column is still null because the trip was planned before the
 * column existed.
 *
 * Why flight/visa specifically — read-time attribution for these per-person
 * categories (the split branch in attributeSpendByCategory, tripData.ts) matches
 * each traveller's split share to its budget row by the stable
 * participant_user_id FIRST, and only falls back to the sub_item NAME snapshot
 * for legacy rows where that id is null. The name-fallback path is fragile: a
 * traveller rename after planning makes the snapshot drift, so the share can land
 * on the wrong row (or none, logging a warning). Stamping the id closes that gap
 * and makes already-planned trips rename-proof, exactly like fresh trips that get
 * the id at plan time.
 *
 * Unlike the generic budget-row backfill, this one is TARGETED at flight/visa,
 * where a per-person row that stays null is genuinely suspicious (every flight /
 * visa row should belong to exactly one traveller), so it REPORTS each row it
 * could not confidently match — shared/ambiguous/guest/renamed rows are surfaced
 * for review rather than guessed at. Rows that don't resolve to exactly one
 * participant are left null (the name-fallback read path remains the safety net).
 *
 * Identification of flight/visa categories reuses `sectionIndexOf` (reportModel)
 * — the SAME mapping the Excel/PDF report uses — so the targeting can never drift
 * from the rest of the app. Owner resolution reuses
 * `buildParticipantUserIdResolver` (tripData) — the SAME resolver the plan-time
 * insert path and the generic backfill use — so backfill/generation/plan-time
 * stay in lockstep.
 *
 * Safe to re-run: only rows with a currently-null participant_user_id are
 * examined, and a row the resolver maps to null is left untouched, so repeated
 * runs converge with no further writes.
 */

const FLIGHT_SECTION = 1;
const VISA_SECTION = 4;

function isFlightOrVisaCategory(categoryName: string | null): boolean {
  if (!categoryName) return false;
  const section = sectionIndexOf(categoryName);
  return section === FLIGHT_SECTION || section === VISA_SECTION;
}

export interface UnmatchedRow {
  tripId: number;
  rowId: number;
  categoryName: string;
  subItem: string | null;
  reason: string;
}

export interface BackfillResult {
  tripsProcessed: number;
  rowsExamined: number;
  rowsStamped: number;
  unmatched: UnmatchedRow[];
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
    `Found ${affectedTrips.length} trip(s) with un-stamped per-person budget rows to scan for flight/visa.`,
  );

  let tripsProcessed = 0;
  let rowsExamined = 0;
  let rowsStamped = 0;
  const unmatched: UnmatchedRow[] = [];

  for (const { tripId } of affectedTrips) {
    if (tripId === null) continue;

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

    // Null per-person rows for this trip (with a sub-item), then keep only the
    // flight/visa ones via the canonical section mapping.
    const allNullRows = await db
      .select({
        id: budgetCategoriesTable.id,
        categoryName: budgetCategoriesTable.categoryName,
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

    const rows = allNullRows.filter((r) =>
      isFlightOrVisaCategory(r.categoryName),
    );

    let tripStamped = 0;
    let tripUnmatched = 0;

    for (const r of rows) {
      rowsExamined += 1;
      const resolved = resolveParticipantUserId(r.subItem);
      if (resolved == null) {
        // No single confident participant match: report, never guess.
        unmatched.push({
          tripId,
          rowId: r.id,
          categoryName: r.categoryName,
          subItem: r.subItem,
          reason:
            "sub_item matched no single trip participant (shared/ambiguous/guest/renamed) — left null, name-fallback read path is the safety net",
        });
        tripUnmatched += 1;
        continue;
      }
      await db
        .update(budgetCategoriesTable)
        .set({ participantUserId: resolved })
        .where(eq(budgetCategoriesTable.id, r.id));
      tripStamped += 1;
      rowsStamped += 1;
    }

    if (tripStamped > 0 || tripUnmatched > 0) {
      tripsProcessed += 1;
      console.log(
        `  trip #${tripId}: stamped ${tripStamped} flight/visa budget row(s)` +
          (tripUnmatched > 0 ? `, ${tripUnmatched} unmatched (reported)` : ""),
      );
    }
  }

  return { tripsProcessed, rowsExamined, rowsStamped, unmatched };
}

async function main() {
  const result = await backfill();
  console.log(
    `\nFlight/visa participant-id backfill complete.\n` +
      `  Trips processed (had work): ${result.tripsProcessed}\n` +
      `  Flight/visa null rows examined: ${result.rowsExamined}\n` +
      `  Rows stamped: ${result.rowsStamped}\n` +
      `  Rows unmatched (need review): ${result.unmatched.length}`,
  );

  if (result.unmatched.length > 0) {
    console.log(
      `\n⚠ Unmatched flight/visa budget rows (left null, name-fallback read path is the safety net):`,
    );
    for (const u of result.unmatched) {
      console.log(
        `  trip #${u.tripId} row #${u.rowId} [${u.categoryName}] sub_item=${u.subItem ?? "null"}: ${u.reason}`,
      );
    }
  }

  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
