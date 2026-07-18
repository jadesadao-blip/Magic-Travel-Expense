import { eq, notExists } from "drizzle-orm";
import { db, tripsTable, tripStatusHistoryTable, usersTable } from "@workspace/db";

/**
 * One-off, idempotent backfill: insert a creation row into trip_status_history
 * for legacy trips that have NO history rows at all.
 *
 * Convention (mirrors POST /api/trips in routes/trips.ts): a creation row has
 * fromStatus === toStatus. For legacy trips the only known starting status is
 * the trip's current status, so the row is written as
 *   fromStatus = toStatus = trip.status
 *   changedBy  = the trip owner (owner_id + users.full_name)
 *   createdAt  = trip.created_at (explicit, overriding the DB default)
 *
 * Safe to re-run: trips that already have any history row are never touched,
 * so a trip backfilled by a previous run is skipped on the next run.
 */

export interface BackfillResult {
  found: number;
  inserted: number;
  failed: number;
}

export async function backfill(): Promise<BackfillResult> {
  // Trips with zero trip_status_history rows, joined to the owner for the name.
  const rows = await db
    .select({
      tripId: tripsTable.id,
      status: tripsTable.status,
      createdAt: tripsTable.createdAt,
      ownerId: tripsTable.ownerId,
      ownerName: usersTable.fullName,
    })
    .from(tripsTable)
    .innerJoin(usersTable, eq(usersTable.id, tripsTable.ownerId))
    .where(
      notExists(
        db
          .select({ id: tripStatusHistoryTable.id })
          .from(tripStatusHistoryTable)
          .where(eq(tripStatusHistoryTable.tripId, tripsTable.id)),
      ),
    );

  console.log(`Found ${rows.length} trip(s) with no status-history rows.`);

  let inserted = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      await db.insert(tripStatusHistoryTable).values({
        tripId: row.tripId,
        fromStatus: row.status,
        toStatus: row.status,
        changedById: row.ownerId,
        changedByName: row.ownerName,
        note: null,
        createdAt: row.createdAt,
      });
      inserted += 1;
      console.log(
        `  trip #${row.tripId}: inserted creation row (status=${row.status}, ` +
          `changedBy=${row.ownerName}, at=${row.createdAt?.toISOString?.() ?? row.createdAt})`,
      );
    } catch (err) {
      failed += 1;
      console.error(
        `  trip #${row.tripId}: FAILED — ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return { found: rows.length, inserted, failed };
}

async function main() {
  const { found, inserted, failed } = await backfill();
  console.log(
    `Backfill complete. ${found} trip(s) lacked history; inserted ${inserted} creation row(s), ${failed} failed.`,
  );
  process.exit(failed > 0 ? 1 : 0);
}

// Only run when executed directly (not imported by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
