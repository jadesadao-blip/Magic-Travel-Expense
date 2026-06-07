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
import { requireAuth, canSeeAllTrips } from "../lib/auth";
import { serializeCategory } from "../lib/tripData";
import type { User } from "@workspace/db";

const router: IRouter = Router();

async function canMutateTrip(tripId: number, user: User): Promise<boolean> {
  const [trip] = await db
    .select()
    .from(tripsTable)
    .where(eq(tripsTable.id, tripId));
  if (!trip) return false;
  return trip.ownerId === user.id || canSeeAllTrips(user);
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
    if (!(await canMutateTrip(params.data.tripId, req.appUser!))) {
      res.status(404).json({ error: "ບໍ່ພົບການເດີນທາງ" });
      return;
    }

    const [category] = await db
      .insert(budgetCategoriesTable)
      .values({
        tripId: params.data.tripId,
        categoryName: parsed.data.categoryName,
        allocatedAmount: parsed.data.allocatedAmount,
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
      res.status(404).json({ error: "ບໍ່ພົບໝວດງົບປະມານ" });
      return;
    }
    if (!(await canMutateTrip(existing.tripId, req.appUser!))) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const [updated] = await db
      .update(budgetCategoriesTable)
      .set(parsed.data)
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
      res.status(404).json({ error: "ບໍ່ພົບໝວດງົບປະມານ" });
      return;
    }
    if (!(await canMutateTrip(existing.tripId, req.appUser!))) {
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
