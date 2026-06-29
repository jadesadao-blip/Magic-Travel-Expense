import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  tripsTable,
  budgetCategoriesTable,
  dailyExpensesTable,
} from "@workspace/db";
import {
  CreateCategoryBody,
  CreateCategoryParams,
  UpdateCategoryBody,
  UpdateCategoryParams,
  UpdateCategoryResponse,
  DeleteCategoryParams,
} from "@workspace/api-zod";
import { requireAuth, canManageAllTrips, isSuperAdmin } from "../lib/auth";
import { serializeCategory, lakRate } from "../lib/tripData";
import {
  MSG_TRIP_NOT_FOUND,
  MSG_TRIP_LOCKED,
  MSG_BUDGET_CATEGORY_NOT_FOUND,
} from "../lib/messages";
import { msg } from "../lib/locale";
import type { User } from "@workspace/db";

const router: IRouter = Router();

const LOCKED_STATUSES = ["SUBMITTED", "APPROVED", "CLEARED"];

type TripMutationResult = "ok" | "not_found" | "forbidden" | "locked";

async function checkTripMutation(
  tripId: number,
  user: User,
): Promise<{ result: TripMutationResult; exchangeRates?: { currency: string; rate: number }[] }> {
  const [trip] = await db
    .select()
    .from(tripsTable)
    .where(eq(tripsTable.id, tripId));
  if (!trip) return { result: "not_found" };
  if (trip.ownerId !== user.id && !canManageAllTrips(user)) return { result: "forbidden" };
  // ADMIN bypasses ownership but still respects the lock; only SUPER_ADMIN may
  // mutate a locked trip's budget plan.
  if (LOCKED_STATUSES.includes(trip.status) && !isSuperAdmin(user)) return { result: "locked" };
  return { result: "ok", exchangeRates: (trip.exchangeRates as { currency: string; rate: number }[]) ?? [] };
}

async function categorySpent(categoryId: number): Promise<number> {
  const rows = await db
    .select({ amountLak: dailyExpensesTable.amountLak })
    .from(dailyExpensesTable)
    .where(eq(dailyExpensesTable.categoryId, categoryId));
  return rows.reduce((s, r) => s + r.amountLak, 0);
}

router.post(
  "/trips/:tripId/categories",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = CreateCategoryParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const parsed = CreateCategoryBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const { result, exchangeRates } = await checkTripMutation(params.data.tripId, req.appUser!);
    if (result === "not_found") {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    if (result === "forbidden") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (result === "locked") {
      res.status(403).json({ error: msg(req, MSG_TRIP_LOCKED) });
      return;
    }

    const currency = parsed.data.currency ?? "LAK";
    const rateSnapshot = lakRate(currency, exchangeRates ?? []);

    const [category] = await db
      .insert(budgetCategoriesTable)
      .values({
        tripId: params.data.tripId,
        categoryName: parsed.data.categoryName,
        subItem: parsed.data.subItem ?? null,
        allocatedAmount: parsed.data.allocatedAmount,
        currency,
        rateSnapshot,
      })
      .returning();

    res.status(201).json(serializeCategory(category, 0));
  },
);

router.patch(
  "/categories/:categoryId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = UpdateCategoryParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const parsed = UpdateCategoryBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [existing] = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.id, params.data.categoryId));
    if (!existing) {
      res.status(404).json({ error: msg(req, MSG_BUDGET_CATEGORY_NOT_FOUND) });
      return;
    }
    const { result, exchangeRates } = await checkTripMutation(existing.tripId, req.appUser!);
    if (result === "locked") {
      res.status(403).json({ error: msg(req, MSG_TRIP_LOCKED) });
      return;
    }
    if (result !== "ok") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const nextCurrency = parsed.data.currency ?? existing.currency;
    const rateSnapshot = lakRate(nextCurrency, exchangeRates ?? []);

    const [updated] = await db
      .update(budgetCategoriesTable)
      .set({ ...parsed.data, rateSnapshot })
      .where(eq(budgetCategoriesTable.id, params.data.categoryId))
      .returning();

    const spent = await categorySpent(updated.id);
    res.json(UpdateCategoryResponse.parse(serializeCategory(updated, spent)));
  },
);

router.delete(
  "/categories/:categoryId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = DeleteCategoryParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [existing] = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.id, params.data.categoryId));
    if (!existing) {
      res.status(404).json({ error: msg(req, MSG_BUDGET_CATEGORY_NOT_FOUND) });
      return;
    }
    const { result } = await checkTripMutation(existing.tripId, req.appUser!);
    if (result === "locked") {
      res.status(403).json({ error: msg(req, MSG_TRIP_LOCKED) });
      return;
    }
    if (result !== "ok") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await db
      .update(dailyExpensesTable)
      .set({ categoryId: null })
      .where(eq(dailyExpensesTable.categoryId, params.data.categoryId));
    await db
      .delete(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.id, params.data.categoryId));

    res.sendStatus(204);
  },
);

export default router;
