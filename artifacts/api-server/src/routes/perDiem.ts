import { Router, type IRouter } from "express";
import { eq, asc, and, isNull } from "drizzle-orm";
import {
  db,
  tripsTable,
  perDiemRecordsTable,
} from "@workspace/db";
import { requireAuth, canSeeAllTrips } from "../lib/auth";
import { generatePerDiemRecords } from "../lib/perDiemGenerator";
import {
  MSG_TRIP_NOT_FOUND,
  MSG_RECORD_NOT_FOUND,
  MSG_PER_DIEM_CLOSED_TRIP,
} from "../lib/messages";
import { msg } from "../lib/locale";

const router: IRouter = Router();

async function loadTrip(tripId: number) {
  const [row] = await db
    .select()
    .from(tripsTable)
    .where(and(eq(tripsTable.id, tripId), isNull(tripsTable.deletedAt)))
    .limit(1);
  return row ?? null;
}

router.get("/trips/:tripId/per-diem", requireAuth, async (req, res): Promise<void> => {
  const tripId = Number(req.params.tripId);
  if (!Number.isInteger(tripId) || tripId <= 0) {
    res.status(400).json({ error: "Invalid tripId" });
    return;
  }

  const trip = await loadTrip(tripId);
  if (!trip) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }

  const user = req.appUser!;
  if (trip.ownerId !== user.id && !canSeeAllTrips(user)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const records = await db
    .select()
    .from(perDiemRecordsTable)
    .where(eq(perDiemRecordsTable.tripId, tripId))
    .orderBy(asc(perDiemRecordsTable.userId), asc(perDiemRecordsTable.expenseDate));

  const byUserMap = new Map<string, { userId: number | null; userName: string; totalLak: number; records: typeof records }>();
  for (const r of records) {
    const key = String(r.userId ?? `anon_${r.userName}`);
    if (!byUserMap.has(key)) {
      byUserMap.set(key, { userId: r.userId, userName: r.userName, totalLak: 0, records: [] });
    }
    const entry = byUserMap.get(key)!;
    entry.totalLak += r.amountLak;
    entry.records.push(r);
  }

  const byUser = Array.from(byUserMap.values()).map(({ userId, userName, totalLak, records: recs }) => ({
    userId,
    userName,
    totalLak,
    records: recs,
  }));

  const totalLak = byUser.reduce((s, u) => s + u.totalLak, 0);

  res.json({
    tripId,
    enabled: trip.perDiemEnabled,
    totalLak,
    byUser,
  });
});

router.post("/trips/:tripId/per-diem/generate", requireAuth, async (req, res): Promise<void> => {
  const tripId = Number(req.params.tripId);
  if (!Number.isInteger(tripId) || tripId <= 0) {
    res.status(400).json({ error: "Invalid tripId" });
    return;
  }

  const trip = await loadTrip(tripId);
  if (!trip) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }

  const user = req.appUser!;
  if (trip.ownerId !== user.id && !canSeeAllTrips(user)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  if (!trip.perDiemEnabled) {
    res.status(400).json({ error: "Per diem is disabled for this trip" });
    return;
  }

  const CLOSED_STATUSES = ["CLEARED", "APPROVED"] as const;
  if (CLOSED_STATUSES.includes(trip.status as typeof CLOSED_STATUSES[number])) {
    res.status(409).json({ error: msg(req, MSG_PER_DIEM_CLOSED_TRIP) });
    return;
  }

  const generated = await generatePerDiemRecords(tripId);

  res.status(201).json({ generated });
});

router.patch("/per-diem/:recordId", requireAuth, async (req, res): Promise<void> => {
  const recordId = Number(req.params.recordId);
  if (!Number.isInteger(recordId) || recordId <= 0) {
    res.status(400).json({ error: "Invalid recordId" });
    return;
  }

  const [existing] = await db
    .select()
    .from(perDiemRecordsTable)
    .where(eq(perDiemRecordsTable.id, recordId))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: msg(req, MSG_RECORD_NOT_FOUND) });
    return;
  }

  const trip = await loadTrip(existing.tripId);
  if (!trip) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }

  const user = req.appUser!;
  if (trip.ownerId !== user.id && !canSeeAllTrips(user)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const { isHalfDay, rateUsed } = req.body as { isHalfDay?: unknown; rateUsed?: unknown };
  const patch: Partial<typeof perDiemRecordsTable.$inferInsert> = {};

  if (typeof isHalfDay === "boolean") patch.isHalfDay = isHalfDay;
  if (typeof rateUsed === "number" && rateUsed >= 0) patch.rateUsed = rateUsed;

  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: "Provide isHalfDay (boolean) or rateUsed (number)" });
    return;
  }

  const updatedIsHalfDay = patch.isHalfDay !== undefined ? patch.isHalfDay : existing.isHalfDay;
  const updatedRate = patch.rateUsed !== undefined ? patch.rateUsed : existing.rateUsed;
  patch.amountLak = updatedRate * (updatedIsHalfDay ? 0.5 : 1);

  const [updated] = await db
    .update(perDiemRecordsTable)
    .set(patch)
    .where(eq(perDiemRecordsTable.id, recordId))
    .returning();

  res.json(updated);
});

router.delete("/per-diem/:recordId", requireAuth, async (req, res): Promise<void> => {
  const recordId = Number(req.params.recordId);
  if (!Number.isInteger(recordId) || recordId <= 0) {
    res.status(400).json({ error: "Invalid recordId" });
    return;
  }

  const [existing] = await db
    .select()
    .from(perDiemRecordsTable)
    .where(eq(perDiemRecordsTable.id, recordId))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: msg(req, MSG_RECORD_NOT_FOUND) });
    return;
  }

  const trip = await loadTrip(existing.tripId);
  if (!trip) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }

  const user = req.appUser!;
  if (trip.ownerId !== user.id && !canSeeAllTrips(user)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  await db.delete(perDiemRecordsTable).where(eq(perDiemRecordsTable.id, recordId));
  res.status(204).send();
});

export default router;
