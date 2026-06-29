import { Router, type IRouter } from "express";
import { eq, sql, and } from "drizzle-orm";
import { db, tripsTable, advanceCashRecordsTable, usersTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import {
  MSG_TRIP_NOT_FOUND,
  MSG_ADVANCE_CASH_ACTIVE_OR_APPROVED_ONLY,
  MSG_ADVANCE_CASH_ALREADY_SAVED,
  MSG_LINE_ITEM_NOT_FOUND,
} from "../lib/messages";
import { msg } from "../lib/locale";

const router: IRouter = Router();

function requireFinanceOrAdmin(user: { role: string }): boolean {
  return (
    user.role === "FINANCE" ||
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN"
  );
}

function canViewAdvanceCash(user: { role: string }, trip: { ownerId: number }, userId: number): boolean {
  return (
    trip.ownerId === userId ||
    user.role === "MANAGER" ||
    user.role === "PRESIDENT" ||
    user.role === "FINANCE" ||
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN"
  );
}

async function recalcAdvanceAmount(tripId: number): Promise<void> {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${advanceCashRecordsTable.amountLak}), 0)`,
    })
    .from(advanceCashRecordsTable)
    .where(eq(advanceCashRecordsTable.tripId, tripId));
  const total = Number(row?.total ?? 0);
  await db
    .update(tripsTable)
    .set({ advanceAmount: total })
    .where(eq(tripsTable.id, tripId));
}

router.get(
  "/trips/:tripId/advance-cash",
  requireAuth,
  async (req, res): Promise<void> => {
    const tripId = parseInt(req.params["tripId"] as string);
    if (!tripId || isNaN(tripId)) {
      res.status(400).json({ error: "Invalid tripId" });
      return;
    }
    const user = req.appUser!;

    const [trip] = await db
      .select({ id: tripsTable.id, ownerId: tripsTable.ownerId })
      .from(tripsTable)
      .where(eq(tripsTable.id, tripId));
    if (!trip) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    if (!canViewAdvanceCash(user, trip, user.id)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const records = await db
      .select({
        record: advanceCashRecordsTable,
        givenByName: usersTable.fullName,
      })
      .from(advanceCashRecordsTable)
      .leftJoin(usersTable, eq(advanceCashRecordsTable.givenById, usersTable.id))
      .where(eq(advanceCashRecordsTable.tripId, tripId))
      .orderBy(advanceCashRecordsTable.givenAt);

    const serialized = records.map(({ record, givenByName }) => ({
      id: record.id,
      tripId: record.tripId,
      amount: record.amount,
      currency: record.currency,
      exchangeRate: record.exchangeRate,
      amountLak: record.amountLak,
      givenById: record.givenById ?? null,
      givenByName: givenByName ?? null,
      givenAt: record.givenAt,
      note: record.note ?? null,
      createdAt: record.createdAt,
    }));

    const totalAdvanceLak = serialized.reduce((s, r) => s + r.amountLak, 0);

    res.json({ records: serialized, totalAdvanceLak });
  },
);

router.post(
  "/trips/:tripId/advance-cash",
  requireAuth,
  async (req, res): Promise<void> => {
    const tripId = parseInt(req.params["tripId"] as string);
    if (!tripId || isNaN(tripId)) {
      res.status(400).json({ error: "Invalid tripId" });
      return;
    }
    const user = req.appUser!;
    if (!requireFinanceOrAdmin(user)) {
      res.status(403).json({ error: "Forbidden: FINANCE or ADMIN required" });
      return;
    }

    const [trip] = await db
      .select()
      .from(tripsTable)
      .where(eq(tripsTable.id, tripId));
    if (!trip) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    if (trip.status !== "ACTIVE" && trip.status !== "APPROVED") {
      res.status(400).json({ error: msg(req, MSG_ADVANCE_CASH_ACTIVE_OR_APPROVED_ONLY) });
      return;
    }

    const { amount, currency, exchangeRate, givenById, givenAt, note } = req.body as {
      amount?: unknown;
      currency?: unknown;
      exchangeRate?: unknown;
      givenById?: unknown;
      givenAt?: unknown;
      note?: unknown;
    };

    if (typeof amount !== "number" || amount <= 0) {
      res.status(400).json({ error: "amount must be a positive number" });
      return;
    }
    if (typeof currency !== "string" || !currency.trim()) {
      res.status(400).json({ error: "currency is required" });
      return;
    }
    const rate = typeof exchangeRate === "number" && exchangeRate > 0 ? exchangeRate : 1;
    const amountLak = amount * rate;

    const resolvedGivenById =
      givenById === undefined || givenById === null
        ? user.id
        : typeof givenById === "number" && Number.isInteger(givenById) && givenById > 0
          ? givenById
          : null;
    if (resolvedGivenById === null) {
      res.status(400).json({ error: "givenById must be a positive integer user ID" });
      return;
    }

    let resolvedGivenAt: Date;
    if (givenAt === undefined || givenAt === null) {
      resolvedGivenAt = new Date();
    } else {
      const parsed = new Date(givenAt as string);
      if (isNaN(parsed.getTime())) {
        res.status(400).json({ error: "givenAt must be a valid ISO date string" });
        return;
      }
      resolvedGivenAt = parsed;
    }

    let created: typeof advanceCashRecordsTable.$inferSelect;
    try {
      [created] = await db
        .insert(advanceCashRecordsTable)
        .values({
          tripId,
          amount,
          currency: currency.trim().toUpperCase(),
          exchangeRate: rate,
          amountLak,
          givenById: resolvedGivenById,
          givenAt: resolvedGivenAt,
          note: typeof note === "string" && note.trim() ? note.trim() : null,
        })
        .returning();
    } catch (err) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23505") {
        res.status(409).json({ error: msg(req, MSG_ADVANCE_CASH_ALREADY_SAVED) });
        return;
      }
      throw err;
    }

    await recalcAdvanceAmount(tripId);

    const [givenByRow] = resolvedGivenById
      ? await db
          .select({ fullName: usersTable.fullName })
          .from(usersTable)
          .where(eq(usersTable.id, resolvedGivenById))
      : [null];

    res.status(201).json({
      id: created.id,
      tripId: created.tripId,
      amount: created.amount,
      currency: created.currency,
      exchangeRate: created.exchangeRate,
      amountLak: created.amountLak,
      givenById: created.givenById ?? null,
      givenByName: givenByRow?.fullName ?? null,
      givenAt: created.givenAt,
      note: created.note ?? null,
      createdAt: created.createdAt,
    });
  },
);

router.delete(
  "/trips/:tripId/advance-cash/:advanceId",
  requireAuth,
  async (req, res): Promise<void> => {
    const tripId = parseInt(req.params["tripId"] as string);
    const advanceId = parseInt(req.params["advanceId"] as string);
    if (!tripId || isNaN(tripId) || !advanceId || isNaN(advanceId)) {
      res.status(400).json({ error: "Invalid tripId or advanceId" });
      return;
    }
    const user = req.appUser!;
    if (!requireFinanceOrAdmin(user)) {
      res.status(403).json({ error: "Forbidden: FINANCE or ADMIN required" });
      return;
    }

    const [trip] = await db
      .select({ id: tripsTable.id })
      .from(tripsTable)
      .where(eq(tripsTable.id, tripId));
    if (!trip) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }

    const [deleted] = await db
      .delete(advanceCashRecordsTable)
      .where(
        and(
          eq(advanceCashRecordsTable.id, advanceId),
          eq(advanceCashRecordsTable.tripId, tripId),
        ),
      )
      .returning({ id: advanceCashRecordsTable.id });

    if (!deleted) {
      res.status(404).json({ error: msg(req, MSG_LINE_ITEM_NOT_FOUND) });
      return;
    }

    await recalcAdvanceAmount(tripId);

    res.status(204).send();
  },
);

export default router;
