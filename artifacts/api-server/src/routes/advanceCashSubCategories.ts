import { Router, type IRouter } from "express";
import { db, advanceCashSubCategoriesTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import type { Request, Response, NextFunction } from "express";

const router: IRouter = Router();

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.appUser?.role !== "ADMIN") {
    res.status(403).json({ error: "Admin ເທົ່ານັ້ນ" });
    return;
  }
  next();
}

router.get(
  "/advance-cash-sub-categories",
  requireAuth,
  async (_req, res): Promise<void> => {
    const rows = await db
      .select({
        id: advanceCashSubCategoriesTable.id,
        name: advanceCashSubCategoriesTable.name,
        isActive: advanceCashSubCategoriesTable.isActive,
      })
      .from(advanceCashSubCategoriesTable)
      .where(eq(advanceCashSubCategoriesTable.isActive, true))
      .orderBy(asc(advanceCashSubCategoriesTable.id));
    res.json(rows);
  },
);

router.get(
  "/advance-cash-sub-categories/all",
  requireAuth,
  requireAdmin,
  async (_req, res): Promise<void> => {
    const rows = await db
      .select()
      .from(advanceCashSubCategoriesTable)
      .orderBy(asc(advanceCashSubCategoriesTable.id));
    res.json(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        isActive: r.isActive,
      })),
    );
  },
);

router.post(
  "/advance-cash-sub-categories",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const { name } = req.body as { name?: unknown };
    if (typeof name !== "string" || name.trim().length === 0 || name.length > 120) {
      res.status(400).json({ error: "name is required (max 120 chars)" });
      return;
    }
    const [created] = await db
      .insert(advanceCashSubCategoriesTable)
      .values({ name: name.trim() })
      .returning({
        id: advanceCashSubCategoriesTable.id,
        name: advanceCashSubCategoriesTable.name,
        isActive: advanceCashSubCategoriesTable.isActive,
      });
    res.status(201).json(created);
  },
);

router.put(
  "/advance-cash-sub-categories/:id",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const { name } = req.body as { name?: unknown };
    if (typeof name !== "string" || name.trim().length === 0 || name.length > 120) {
      res.status(400).json({ error: "name is required (max 120 chars)" });
      return;
    }
    const [updated] = await db
      .update(advanceCashSubCategoriesTable)
      .set({ name: name.trim(), updatedAt: new Date() })
      .where(eq(advanceCashSubCategoriesTable.id, id))
      .returning({
        id: advanceCashSubCategoriesTable.id,
        name: advanceCashSubCategoriesTable.name,
        isActive: advanceCashSubCategoriesTable.isActive,
      });
    if (!updated) {
      res.status(404).json({ error: "ບໍ່ພົບລາຍການ" });
      return;
    }
    res.json(updated);
  },
);

router.patch(
  "/advance-cash-sub-categories/:id/toggle",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const current = await db
      .select({ isActive: advanceCashSubCategoriesTable.isActive })
      .from(advanceCashSubCategoriesTable)
      .where(eq(advanceCashSubCategoriesTable.id, id));
    if (current.length === 0) {
      res.status(404).json({ error: "ບໍ່ພົບລາຍການ" });
      return;
    }
    const [updated] = await db
      .update(advanceCashSubCategoriesTable)
      .set({ isActive: !current[0].isActive, updatedAt: new Date() })
      .where(eq(advanceCashSubCategoriesTable.id, id))
      .returning({
        id: advanceCashSubCategoriesTable.id,
        name: advanceCashSubCategoriesTable.name,
        isActive: advanceCashSubCategoriesTable.isActive,
      });
    res.json(updated);
  },
);

export default router;
