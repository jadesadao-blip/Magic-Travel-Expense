import { Router, type IRouter } from "express";
import { db, masterCategoriesTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { MSG_MASTER_CATEGORY_NOT_FOUND, MSG_ADMIN_ONLY } from "../lib/messages";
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

// ── Handlers (shared between legacy and admin/master-data paths) ──────────────

async function listActiveCategories(_req: Request, res: Response): Promise<void> {
  const cats = await db
    .select({
      id: masterCategoriesTable.id,
      name: masterCategoriesTable.name,
      displayOrder: masterCategoriesTable.displayOrder,
      suggestionsMode: masterCategoriesTable.suggestionsMode,
      subItemSuggestions: masterCategoriesTable.subItemSuggestions,
    })
    .from(masterCategoriesTable)
    .where(eq(masterCategoriesTable.isActive, true))
    .orderBy(
      asc(masterCategoriesTable.displayOrder),
      asc(masterCategoriesTable.name),
    );
  res.json(cats);
}

async function listAllCategories(_req: Request, res: Response): Promise<void> {
  const cats = await db
    .select()
    .from(masterCategoriesTable)
    .orderBy(
      asc(masterCategoriesTable.displayOrder),
      asc(masterCategoriesTable.name),
    );
  res.json(
    cats.map((c) => ({
      id: c.id,
      name: c.name,
      displayOrder: c.displayOrder,
      isActive: c.isActive,
      suggestionsMode: c.suggestionsMode,
      subItemSuggestions: c.subItemSuggestions,
    })),
  );
}

async function createCategory(req: Request, res: Response): Promise<void> {
  const { name, displayOrder } = req.body as { name?: unknown; displayOrder?: unknown };
  if (typeof name !== "string" || name.trim().length === 0 || name.length > 100) {
    res.status(400).json({ error: "name is required (max 100 chars)" });
    return;
  }
  const order = typeof displayOrder === "number" && Number.isInteger(displayOrder) ? displayOrder : 0;
  const [created] = await db
    .insert(masterCategoriesTable)
    .values({ name: name.trim(), displayOrder: order })
    .returning({
      id: masterCategoriesTable.id,
      name: masterCategoriesTable.name,
      displayOrder: masterCategoriesTable.displayOrder,
      isActive: masterCategoriesTable.isActive,
      suggestionsMode: masterCategoriesTable.suggestionsMode,
      subItemSuggestions: masterCategoriesTable.subItemSuggestions,
    });
  res.status(201).json(created);
}

async function patchCategory(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as {
    name?: unknown;
    displayOrder?: unknown;
    isActive?: unknown;
    suggestionsMode?: unknown;
    subItemSuggestions?: unknown;
  };
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.name === "string" && body.name.trim().length > 0) patch.name = body.name.trim();
  if (typeof body.displayOrder === "number" && Number.isInteger(body.displayOrder)) patch.displayOrder = body.displayOrder;
  if (typeof body.isActive === "boolean") patch.isActive = body.isActive;
  if (typeof body.suggestionsMode === "string" && (body.suggestionsMode === "text" || body.suggestionsMode === "person")) {
    patch.suggestionsMode = body.suggestionsMode;
  }
  if (Array.isArray(body.subItemSuggestions)) {
    patch.subItemSuggestions = (body.subItemSuggestions as unknown[])
      .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      .map((s) => s.trim());
  }
  const [updated] = await db
    .update(masterCategoriesTable)
    .set(patch)
    .where(eq(masterCategoriesTable.id, id))
    .returning({
      id: masterCategoriesTable.id,
      name: masterCategoriesTable.name,
      displayOrder: masterCategoriesTable.displayOrder,
      isActive: masterCategoriesTable.isActive,
      suggestionsMode: masterCategoriesTable.suggestionsMode,
      subItemSuggestions: masterCategoriesTable.subItemSuggestions,
    });
  if (!updated) {
    res.status(404).json({ error: msg(req, MSG_MASTER_CATEGORY_NOT_FOUND) });
    return;
  }
  res.json(updated);
}

async function softDeleteCategory(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deactivated] = await db
    .update(masterCategoriesTable)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(masterCategoriesTable.id, id))
    .returning({ id: masterCategoriesTable.id });
  if (!deactivated) {
    res.status(404).json({ error: msg(req, MSG_MASTER_CATEGORY_NOT_FOUND) });
    return;
  }
  res.sendStatus(204);
}

// ── Legacy paths (/master-categories) ────────────────────────────────────────

router.get("/master-categories", requireAuth, listActiveCategories);
router.get("/master-categories/all", requireAuth, requireAdmin, listAllCategories);
router.post("/master-categories", requireAuth, requireAdmin, createCategory);
router.patch("/master-categories/:id", requireAuth, requireAdmin, patchCategory);
router.delete("/master-categories/:id", requireAuth, requireAdmin, softDeleteCategory);

// ── Admin master-data paths (/admin/master-data/categories) ──────────────────

router.get("/admin/master-data/categories", requireAuth, requireAdmin, listAllCategories);
router.post("/admin/master-data/categories", requireAuth, requireAdmin, createCategory);
router.patch("/admin/master-data/categories/:id", requireAuth, requireAdmin, patchCategory);
router.delete("/admin/master-data/categories/:id", requireAuth, requireAdmin, softDeleteCategory);

export default router;
