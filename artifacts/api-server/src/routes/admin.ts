import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, and, isNotNull, isNull, gte, lte, inArray, desc, sql } from "drizzle-orm";
import { db, tripsTable, dailyExpensesTable, activitiesTable, usersTable, companySettingsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { EXTERNAL_DEPT } from "../constants/external";
import { sendTestEmail } from "../lib/email";
import {
  MSG_TRIP_NOT_FOUND_OR_NOT_DELETED,
  MSG_EXPENSE_NOT_FOUND_OR_NOT_DELETED,
  MSG_INVALID_EMAIL_ADDRESS,
  MSG_EMAIL_SEND_FAILED,
  MSG_REQUIRE_ADMIN_ROLE,
  MSG_REQUIRE_SUPER_ADMIN_ROLE,
  MSG_TRIP_IDS_REQUIRED,
} from "../lib/messages";
import { msg } from "../lib/locale";

const router: IRouter = Router();

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_REQUIRE_ADMIN_ROLE) });
    return;
  }
  next();
}

function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_REQUIRE_SUPER_ADMIN_ROLE) });
    return;
  }
  next();
}

router.get(
  "/admin/trips/deleted",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { from, to } = req.query as Record<string, string | undefined>;

    const conditions = [isNotNull(tripsTable.deletedAt)];
    if (from) conditions.push(gte(tripsTable.deletedAt, new Date(from)));
    if (to) conditions.push(lte(tripsTable.deletedAt, new Date(to)));

    const rows = await db
      .select({
        id: tripsTable.id,
        tripName: tripsTable.tripName,
        destination: tripsTable.destination,
        startDate: tripsTable.startDate,
        endDate: tripsTable.endDate,
        status: tripsTable.status,
        ownerId: tripsTable.ownerId,
        ownerName: usersTable.fullName,
        deletedAt: tripsTable.deletedAt,
        deletedById: tripsTable.deletedById,
        createdAt: tripsTable.createdAt,
      })
      .from(tripsTable)
      .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
      .where(and(...conditions))
      .orderBy(tripsTable.deletedAt);

    res.json({ data: rows });
  },
);

/**
 * Read-only oversight list of every EXTERNAL-user plan (owner is in the external
 * department), with planned (sum of activity budgets) vs actual (sum of expense
 * amountLak) totals. Admins/super-admins only. This pulls no per-diem/approval
 * data — external plans have none — it is purely a management overview.
 */
router.get(
  "/admin/external-trips",
  requireAuth,
  requireAdmin,
  async (_req: Request, res: Response): Promise<void> => {
    const coerce = (v: unknown): number => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };

    const trips = await db
      .select({
        id: tripsTable.id,
        tripName: tripsTable.tripName,
        destination: tripsTable.destination,
        startDate: tripsTable.startDate,
        endDate: tripsTable.endDate,
        baseCurrency: tripsTable.baseCurrency,
        ownerId: tripsTable.ownerId,
        ownerName: usersTable.fullName,
      })
      .from(tripsTable)
      .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
      .where(
        and(
          eq(usersTable.department, EXTERNAL_DEPT),
          isNull(tripsTable.deletedAt),
        ),
      )
      .orderBy(desc(tripsTable.startDate));

    const tripIds = trips.map((t) => t.id);
    const plannedMap = new Map<number, number>();
    const actualMap = new Map<number, number>();
    const countMap = new Map<number, number>();

    if (tripIds.length > 0) {
      const planned = await db
        .select({
          tripId: activitiesTable.tripId,
          total: sql<number>`coalesce(sum(${activitiesTable.plannedAmount}), 0)`,
        })
        .from(activitiesTable)
        .where(inArray(activitiesTable.tripId, tripIds))
        .groupBy(activitiesTable.tripId);
      for (const row of planned) plannedMap.set(row.tripId, coerce(row.total));

      const actual = await db
        .select({
          tripId: dailyExpensesTable.tripId,
          total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)`,
          count: sql<number>`count(*)`,
        })
        .from(dailyExpensesTable)
        .where(
          and(
            inArray(dailyExpensesTable.tripId, tripIds),
            isNull(dailyExpensesTable.deletedAt),
          ),
        )
        .groupBy(dailyExpensesTable.tripId);
      for (const row of actual) {
        actualMap.set(row.tripId, coerce(row.total));
        countMap.set(row.tripId, coerce(row.count));
      }
    }

    res.json({
      data: trips.map((t) => ({
        id: t.id,
        tripName: t.tripName,
        destination: t.destination,
        startDate: t.startDate,
        endDate: t.endDate,
        baseCurrency: t.baseCurrency,
        ownerName: t.ownerName,
        plannedTotal: plannedMap.get(t.id) ?? 0,
        actualTotalLak: actualMap.get(t.id) ?? 0,
        expenseCount: countMap.get(t.id) ?? 0,
      })),
    });
  },
);

router.get(
  "/admin/expenses/deleted",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { tripId } = req.query as Record<string, string | undefined>;

    const conditions = [isNotNull(dailyExpensesTable.deletedAt)];
    if (tripId) {
      const parsedTripId = parseInt(tripId);
      if (!isNaN(parsedTripId)) conditions.push(eq(dailyExpensesTable.tripId, parsedTripId));
    }

    const rows = await db
      .select()
      .from(dailyExpensesTable)
      .where(and(...conditions))
      .orderBy(dailyExpensesTable.deletedAt);

    res.json({ data: rows });
  },
);

router.post(
  "/admin/trips/:tripId/restore",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const tripId = parseInt(String(req.params.tripId));
    if (isNaN(tripId)) {
      res.status(400).json({ error: "Invalid tripId" });
      return;
    }

    const [trip] = await db
      .select()
      .from(tripsTable)
      .where(and(eq(tripsTable.id, tripId), isNotNull(tripsTable.deletedAt)));

    if (!trip) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND_OR_NOT_DELETED) });
      return;
    }

    await db
      .update(tripsTable)
      .set({ deletedAt: null, deletedById: null })
      .where(eq(tripsTable.id, tripId));

    await db
      .update(dailyExpensesTable)
      .set({ deletedAt: null, deletedById: null })
      .where(
        and(
          eq(dailyExpensesTable.tripId, tripId),
          eq(dailyExpensesTable.deletedAt, trip.deletedAt!),
        ),
      );

    res.json({ message: "Trip restored successfully" });
  },
);

router.post(
  "/admin/expenses/:expenseId/restore",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const expenseId = parseInt(String(req.params.expenseId));
    if (isNaN(expenseId)) {
      res.status(400).json({ error: "Invalid expenseId" });
      return;
    }

    const [expense] = await db
      .select()
      .from(dailyExpensesTable)
      .where(and(eq(dailyExpensesTable.id, expenseId), isNotNull(dailyExpensesTable.deletedAt)));

    if (!expense) {
      res.status(404).json({ error: msg(req, MSG_EXPENSE_NOT_FOUND_OR_NOT_DELETED) });
      return;
    }

    await db
      .update(dailyExpensesTable)
      .set({ deletedAt: null, deletedById: null })
      .where(eq(dailyExpensesTable.id, expenseId));

    res.json({ message: "Expense restored successfully" });
  },
);

// ── Bulk Delete (SUPER_ADMIN only) ────────────────────────────────────────

router.delete(
  "/admin/trips/bulk",
  requireAuth,
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { tripIds } = req.body as { tripIds?: unknown };
    if (
      !Array.isArray(tripIds) ||
      tripIds.length === 0 ||
      tripIds.some((id) => typeof id !== "number" || !Number.isInteger(id))
    ) {
      res.status(400).json({ error: msg(req, MSG_TRIP_IDS_REQUIRED) });
      return;
    }
    const ids = tripIds as number[];
    const now = new Date();
    const user = req.appUser!;

    await db
      .update(dailyExpensesTable)
      .set({ deletedAt: now, deletedById: user.id })
      .where(
        and(
          inArray(dailyExpensesTable.tripId, ids),
          isNotNull(dailyExpensesTable.tripId),
        ),
      );

    await db
      .update(tripsTable)
      .set({ deletedAt: now, deletedById: user.id })
      .where(inArray(tripsTable.id, ids));

    res.json({ deleted: ids.length, message: `ລຶບ ${ids.length} ລາຍການສຳເລັດ` });
  },
);

// ── Company Settings ──────────────────────────────────────────────────────

router.get(
  "/admin/company-settings",
  requireAuth,
  requireAdmin,
  async (_req: Request, res: Response): Promise<void> => {
    const rows = await db.select().from(companySettingsTable);
    const settings: Record<string, string> = {};
    for (const row of rows) {
      settings[row.settingKey] = row.settingValue;
    }
    res.json(settings);
  },
);

router.patch(
  "/admin/company-settings",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const body = req.body as Record<string, string>;
    if (typeof body !== "object" || Array.isArray(body)) {
      res.status(400).json({ error: "Body must be an object of key-value pairs" });
      return;
    }
    for (const [key, value] of Object.entries(body)) {
      if (typeof value !== "string") continue;
      await db
        .insert(companySettingsTable)
        .values({ settingKey: key, settingValue: value })
        .onConflictDoUpdate({
          target: companySettingsTable.settingKey,
          set: { settingValue: value, updatedAt: new Date() },
        });
    }
    const rows = await db.select().from(companySettingsTable);
    const settings: Record<string, string> = {};
    for (const row of rows) {
      settings[row.settingKey] = row.settingValue;
    }
    res.json(settings);
  },
);

/**
 * Admin-only: send a single test email through the Resend helper so domain /
 * delivery can be verified independently of the daily reminder job.
 * Body: { to: string }.
 */
router.post(
  "/admin/test-email",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const to = (req.body as { to?: unknown })?.to;
    if (typeof to !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      res.status(400).json({ error: msg(req, MSG_INVALID_EMAIL_ADDRESS) });
      return;
    }
    const sent = await sendTestEmail(to);
    if (sent) {
      res.json({ success: true, to });
    } else {
      res.status(502).json({
        success: false,
        error: msg(req, MSG_EMAIL_SEND_FAILED),
      });
    }
  },
);

export default router;
