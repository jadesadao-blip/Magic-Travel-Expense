import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { inArray, eq } from "drizzle-orm";
import { db, tripsTable, budgetCategoriesTable, usersTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { MSG_REQUIRE_MANAGER_OR_FINANCE } from "../lib/messages";
import { msg } from "../lib/locale";

const router: IRouter = Router();

function requireManagerOrFinance(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "PRESIDENT" && role !== "FINANCE" && role !== "ADMIN") {
    res.status(403).json({ error: msg(req, MSG_REQUIRE_MANAGER_OR_FINANCE) });
    return;
  }
  next();
}

function isAdvanceCash(categoryName: string | null): boolean {
  if (!categoryName) return false;
  return categoryName === "ເງິນແຮ" || categoryName.startsWith("V.");
}

const OUTSTANDING_STATUSES = ["ACTIVE", "SUBMITTED", "APPROVED"] as const;

router.get(
  "/advances",
  requireAuth,
  requireManagerOrFinance,
  async (_req: Request, res: Response): Promise<void> => {
    const trips = await db
      .select({
        id: tripsTable.id,
        tripName: tripsTable.tripName,
        destination: tripsTable.destination,
        startDate: tripsTable.startDate,
        endDate: tripsTable.endDate,
        status: tripsTable.status,
        createdAt: tripsTable.createdAt,
        ownerId: tripsTable.ownerId,
        ownerName: usersTable.fullName,
        ownerEmployeeCode: usersTable.employeeCode,
        ownerDepartment: usersTable.department,
        ownerAvatarUrl: usersTable.avatarUrl,
      })
      .from(tripsTable)
      .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
      .where(inArray(tripsTable.status, [...OUTSTANDING_STATUSES]));

    if (trips.length === 0) {
      res.json([]);
      return;
    }

    const tripIds = trips.map((t) => t.id);

    const allCats = await db
      .select({
        tripId: budgetCategoriesTable.tripId,
        categoryName: budgetCategoriesTable.categoryName,
        currency: budgetCategoriesTable.currency,
        allocatedAmount: budgetCategoriesTable.allocatedAmount,
        rateSnapshot: budgetCategoriesTable.rateSnapshot,
      })
      .from(budgetCategoriesTable)
      .where(inArray(budgetCategoriesTable.tripId, tripIds));

    type CurrencyLine = { currency: string; amount: number; amountLak: number };
    const advanceMap = new Map<number, CurrencyLine[]>();

    for (const cat of allCats) {
      if (!isAdvanceCash(cat.categoryName)) continue;
      const rate = cat.rateSnapshot ?? 1;
      const amountLak = Number(cat.allocatedAmount) * rate;
      const existing = advanceMap.get(cat.tripId) ?? [];
      const currEntry = existing.find((e) => e.currency === cat.currency);
      if (currEntry) {
        currEntry.amount += Number(cat.allocatedAmount);
        currEntry.amountLak += amountLak;
      } else {
        existing.push({
          currency: cat.currency,
          amount: Number(cat.allocatedAmount),
          amountLak,
        });
      }
      advanceMap.set(cat.tripId, existing);
    }

    const result = trips
      .filter((t) => advanceMap.has(t.id))
      .map((t) => {
        const advances = advanceMap.get(t.id)!;
        const totalAdvanceLak = advances.reduce((s, a) => s + a.amountLak, 0);
        return {
          tripId: t.id,
          tripName: t.tripName,
          destination: t.destination ?? null,
          startDate: t.startDate,
          endDate: t.endDate,
          status: t.status,
          issuedAt: t.createdAt,
          employee: {
            id: t.ownerId,
            fullName: t.ownerName,
            employeeCode: t.ownerEmployeeCode ?? null,
            department: t.ownerDepartment ?? null,
            avatarUrl: t.ownerAvatarUrl ?? null,
          },
          advances,
          totalAdvanceLak,
        };
      });

    result.sort((a, b) => b.totalAdvanceLak - a.totalAdvanceLak);
    res.json(result);
  },
);

export default router;
