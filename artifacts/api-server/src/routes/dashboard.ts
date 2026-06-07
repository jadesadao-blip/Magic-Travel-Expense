import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, tripsTable, usersTable } from "@workspace/db";
import { GetDashboardResponse } from "@workspace/api-zod";
import { requireAuth, canSeeAllTrips } from "../lib/auth";
import { budgetByTrips, spentByTrips, topCategoryByTrips, serializeTrip } from "../lib/tripData";

const router: IRouter = Router();

router.get("/dashboard", requireAuth, async (req, res): Promise<void> => {
  const user = req.appUser!;
  const seeAll = canSeeAllTrips(user);

  const trips = await db
    .select({ trip: tripsTable, ownerName: usersTable.fullName })
    .from(tripsTable)
    .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
    .where(seeAll ? undefined : eq(tripsTable.ownerId, user.id))
    .orderBy(desc(tripsTable.createdAt));

  const tripIds = trips.map((t) => t.trip.id);
  const [budgetMap, spentMap, topCatMap] = await Promise.all([
    budgetByTrips(tripIds),
    spentByTrips(tripIds),
    topCategoryByTrips(tripIds),
  ]);

  let totalBudget = 0;
  let totalSpent = 0;
  let activeTrips = 0;
  const statusCounts = new Map<string, number>();

  for (const { trip } of trips) {
    totalBudget += budgetMap.get(trip.id) ?? 0;
    totalSpent += spentMap.get(trip.id) ?? 0;
    if (trip.status === "ACTIVE") activeTrips += 1;
    statusCounts.set(trip.status, (statusCounts.get(trip.status) ?? 0) + 1);
  }

  const recentTrips = trips.slice(0, 5).map(({ trip, ownerName }) => ({
    ...serializeTrip(
      trip,
      ownerName,
      budgetMap.get(trip.id) ?? 0,
      spentMap.get(trip.id) ?? 0,
    ),
    topCategory: topCatMap.get(trip.id) ?? null,
  }));

  res.json(
    GetDashboardResponse.parse({
      totalTrips: trips.length,
      activeTrips,
      totalBudget,
      totalSpent,
      recentTrips,
      statusBreakdown: Array.from(statusCounts.entries()).map(
        ([status, count]) => ({ status, count }),
      ),
    }),
  );
});

export default router;
