import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { sql, eq, and, isNull, ne } from "drizzle-orm";
import {
  db,
  tripsTable,
  dailyExpensesTable,
  budgetCategoriesTable,
  usersTable,
} from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { MSG_REQUIRE_MANAGER_OR_ADMIN } from "../lib/messages";
import { msg } from "../lib/locale";

function requireManagerOrAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const role = req.appUser?.role;
  if (role !== "PRESIDENT" && role !== "ADMIN" && role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_REQUIRE_MANAGER_OR_ADMIN) });
    return;
  }
  next();
}

const router: IRouter = Router();

/**
 * GET /api/analytics/personal
 * YTD spending for the logged-in user:
 *   - Monthly breakdown (all 12 months, 0 when no spend)
 *   - Category breakdown (top 8 by LAK, from actual daily_expenses rows)
 */
router.get(
  "/analytics/personal",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const userId = req.appUser!.id;
    const year = new Date().getFullYear();

    const monthlyRows = await db
      .select({
        month: sql<number>`EXTRACT(MONTH FROM ${dailyExpensesTable.expenseDate}::date)`,
        total: sql<number>`COALESCE(SUM(${dailyExpensesTable.amountLak}), 0)`,
      })
      .from(dailyExpensesTable)
      .innerJoin(tripsTable, eq(dailyExpensesTable.tripId, tripsTable.id))
      .where(
        and(
          sql`${tripsTable.ownerId} = ${userId} AND EXTRACT(YEAR FROM ${dailyExpensesTable.expenseDate}::date) = ${year}`,
          ne(tripsTable.status, "DRAFT"),
          isNull(tripsTable.deletedAt),
          isNull(dailyExpensesTable.deletedAt),
        ),
      )
      .groupBy(
        sql`EXTRACT(MONTH FROM ${dailyExpensesTable.expenseDate}::date)`,
      );

    const catRows = await db
      .select({
        categoryName:
          sql<string>`COALESCE(${budgetCategoriesTable.categoryName}, 'ອື່ນໆ')`,
        total: sql<number>`COALESCE(SUM(${dailyExpensesTable.amountLak}), 0)`,
      })
      .from(dailyExpensesTable)
      .leftJoin(
        budgetCategoriesTable,
        eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id),
      )
      .innerJoin(tripsTable, eq(dailyExpensesTable.tripId, tripsTable.id))
      .where(
        and(
          sql`${tripsTable.ownerId} = ${userId} AND EXTRACT(YEAR FROM ${dailyExpensesTable.expenseDate}::date) = ${year}`,
          ne(tripsTable.status, "DRAFT"),
          isNull(tripsTable.deletedAt),
          isNull(dailyExpensesTable.deletedAt),
        ),
      )
      .groupBy(
        sql`COALESCE(${budgetCategoriesTable.categoryName}, 'ອື່ນໆ')`,
      )
      .orderBy(
        sql`COALESCE(SUM(${dailyExpensesTable.amountLak}), 0) DESC`,
      )
      .limit(8);

    const ytdTotal = catRows.reduce((s, r) => s + Number(r.total), 0);

    const monthly = Array.from({ length: 12 }, (_, i) => {
      const row = monthlyRows.find((r) => Number(r.month) === i + 1);
      return { month: i + 1, total: row ? Number(row.total) : 0 };
    });

    const categories = catRows.map((r) => ({
      categoryName: r.categoryName,
      total: Number(r.total),
      pct:
        ytdTotal > 0
          ? Math.round((Number(r.total) / ytdTotal) * 100)
          : 0,
    }));

    res.json({ ytdTotal, monthly, categories });
  },
);

/**
 * GET /api/analytics/company
 * Company-wide YTD analytics (MANAGER / ADMIN only):
 *   - Top 5 travelers by total LAK spent
 *   - Global spend grouped by category (top 8)
 */
router.get(
  "/analytics/company",
  requireAuth,
  requireManagerOrAdmin,
  async (_req: Request, res: Response): Promise<void> => {
    const year = new Date().getFullYear();

    const travelersRows = await db
      .select({
        userId: tripsTable.ownerId,
        fullName: usersTable.fullName,
        total: sql<number>`COALESCE(SUM(${dailyExpensesTable.amountLak}), 0)`,
      })
      .from(dailyExpensesTable)
      .innerJoin(tripsTable, eq(dailyExpensesTable.tripId, tripsTable.id))
      .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
      .where(
        and(
          sql`EXTRACT(YEAR FROM ${dailyExpensesTable.expenseDate}::date) = ${year}`,
          ne(tripsTable.status, "DRAFT"),
          isNull(tripsTable.deletedAt),
          isNull(dailyExpensesTable.deletedAt),
        ),
      )
      .groupBy(tripsTable.ownerId, usersTable.fullName)
      .orderBy(sql`COALESCE(SUM(${dailyExpensesTable.amountLak}), 0) DESC`)
      .limit(5);

    const catRows = await db
      .select({
        categoryName:
          sql<string>`COALESCE(${budgetCategoriesTable.categoryName}, 'ອື່ນໆ')`,
        total: sql<number>`COALESCE(SUM(${dailyExpensesTable.amountLak}), 0)`,
      })
      .from(dailyExpensesTable)
      .leftJoin(
        budgetCategoriesTable,
        eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id),
      )
      .innerJoin(tripsTable, eq(dailyExpensesTable.tripId, tripsTable.id))
      .where(
        and(
          sql`EXTRACT(YEAR FROM ${dailyExpensesTable.expenseDate}::date) = ${year}`,
          ne(tripsTable.status, "DRAFT"),
          isNull(tripsTable.deletedAt),
          isNull(dailyExpensesTable.deletedAt),
        ),
      )
      .groupBy(
        sql`COALESCE(${budgetCategoriesTable.categoryName}, 'ອື່ນໆ')`,
      )
      .orderBy(
        sql`COALESCE(SUM(${dailyExpensesTable.amountLak}), 0) DESC`,
      )
      .limit(8);

    const companyTotal = catRows.reduce((s, r) => s + Number(r.total), 0);

    const topTravelers = travelersRows.map((r) => ({
      userId: r.userId,
      fullName: r.fullName,
      total: Number(r.total),
    }));

    const categories = catRows.map((r) => ({
      categoryName: r.categoryName,
      total: Number(r.total),
      pct:
        companyTotal > 0
          ? Math.round((Number(r.total) / companyTotal) * 100)
          : 0,
    }));

    res.json({ companyTotal, topTravelers, categories });
  },
);

export default router;
