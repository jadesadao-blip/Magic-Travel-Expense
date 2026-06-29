import { Router, type IRouter } from "express";
import { db, advanceCashSubCategoriesTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { MSG_LINE_ITEM_NOT_FOUND, MSG_ADMIN_ONLY } from "../lib/messages";
import { msg } from "../lib/locale";
import type { Request, Response, NextFunction } from "express";

const router: IRouter = Router();

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_ADMIN_ONLY) });
    return;
  }
  next();
}

// ── Handlers ──────────────────────────────────────────────────────────────────

async function listActive(_req: Request, res: Response): Promise<void> {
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
}

async function listAll(_req: Request, res: Response): Promise<void> {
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
}

async function createSubCategory(req: Request, res: Response): Promise<void> {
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
}

async function updateSubCategory(req: Request, res: Response): Promise<void> {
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
    res.status(404).json({ error: msg(req, MSG_LINE_ITEM_NOT_FOUND) });
    return;
  }
  res.json(updated);
}

async function toggleSubCategory(req: Request, res: Response): Promise<void> {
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
    res.status(404).json({ error: msg(req, MSG_LINE_ITEM_NOT_FOUND) });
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
}

async function softDeleteSubCategory(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deactivated] = await db
    .update(advanceCashSubCategoriesTable)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(advanceCashSubCategoriesTable.id, id))
    .returning({ id: advanceCashSubCategoriesTable.id });
  if (!deactivated) {
    res.status(404).json({ error: msg(req, MSG_LINE_ITEM_NOT_FOUND) });
    return;
  }
  res.sendStatus(204);
}

// ── Legacy paths (/advance-cash-sub-categories) ───────────────────────────────

router.get("/advance-cash-sub-categories", requireAuth, listActive);
// Read-only name resolution for ALL sub-categories (active + inactive). Needed by
// the trip detail reserve breakdown to label spend recorded against a now-inactive
// sub-category with its real name instead of lumping it as "uncategorized". Returns
// only id/name/isActive (non-sensitive master-data), so it is auth-gated, not
// admin-gated, unlike the admin management `/all` endpoint below.
router.get("/advance-cash-sub-categories/names", requireAuth, listAll);
router.get("/advance-cash-sub-categories/all", requireAuth, requireAdmin, listAll);
router.post("/advance-cash-sub-categories", requireAuth, requireAdmin, createSubCategory);
router.put("/advance-cash-sub-categories/:id", requireAuth, requireAdmin, updateSubCategory);
router.patch("/advance-cash-sub-categories/:id/toggle", requireAuth, requireAdmin, toggleSubCategory);
router.delete("/advance-cash-sub-categories/:id", requireAuth, requireAdmin, softDeleteSubCategory);

// ── Admin master-data paths (/admin/master-data/advance-cash-categories) ──────

router.get("/admin/master-data/advance-cash-categories", requireAuth, requireAdmin, listAll);
router.post("/admin/master-data/advance-cash-categories", requireAuth, requireAdmin, createSubCategory);
router.put("/admin/master-data/advance-cash-categories/:id", requireAuth, requireAdmin, updateSubCategory);
router.patch("/admin/master-data/advance-cash-categories/:id/toggle", requireAuth, requireAdmin, toggleSubCategory);
router.delete("/admin/master-data/advance-cash-categories/:id", requireAuth, requireAdmin, softDeleteSubCategory);

export default router;
