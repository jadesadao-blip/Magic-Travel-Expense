import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, asc, and } from "drizzle-orm";
import { db, overseasAllowancesTable, employeeLevelsTable } from "@workspace/db";
import { requireAuth, isSuperAdmin } from "../lib/auth";

const router: IRouter = Router();

function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.appUser || !isSuperAdmin(req.appUser)) {
    res.status(403).json({ error: "Super Admin ເທົ່ານັ້ນ" });
    return;
  }
  next();
}

function requireAdminOrSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    res.status(403).json({ error: "Admin ເທົ່ານັ້ນ" });
    return;
  }
  next();
}

// ── Handlers for overseas allowances ─────────────────────────────────────────

async function listOverseasAllowances(req: Request, res: Response): Promise<void> {
  const { country, level } = req.query as { country?: string; level?: string };

  const conditions = [];
  if (country && country.trim().length > 0) {
    conditions.push(eq(overseasAllowancesTable.country, country.trim()));
  }
  if (level !== undefined) {
    const lvl = Number(level);
    if (!Number.isInteger(lvl) || lvl <= 0) {
      res.status(400).json({ error: "level must be a positive integer" });
      return;
    }
    conditions.push(eq(overseasAllowancesTable.level, lvl));
  }

  const rows = await db
    .select()
    .from(overseasAllowancesTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(overseasAllowancesTable.country), asc(overseasAllowancesTable.level));
  res.json(rows);
}

async function createOverseasAllowance(req: Request, res: Response): Promise<void> {
  const { country, level, mealRate, accommodationRate, transportRate, notes } = req.body as {
    country?: unknown;
    level?: unknown;
    mealRate?: unknown;
    accommodationRate?: unknown;
    transportRate?: unknown;
    notes?: unknown;
  };
  if (
    typeof country !== "string" ||
    country.trim().length === 0 ||
    typeof level !== "number" ||
    !Number.isInteger(level) ||
    level <= 0 ||
    typeof mealRate !== "number" ||
    mealRate < 0
  ) {
    res.status(400).json({ error: "country (string), level (positive integer) and mealRate (non-negative number) are required" });
    return;
  }
  const [created] = await db
    .insert(overseasAllowancesTable)
    .values({
      country: country.trim(),
      level,
      mealRate,
      accommodationRate: typeof accommodationRate === "number" && accommodationRate >= 0 ? accommodationRate : 0,
      transportRate: typeof transportRate === "number" && transportRate >= 0 ? transportRate : 0,
      notes: typeof notes === "string" && notes.trim().length > 0 ? notes.trim() : null,
    })
    .returning();
  res.status(201).json(created);
}

async function patchOverseasAllowance(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { mealRate, accommodationRate, transportRate, notes } = req.body as {
    mealRate?: unknown;
    accommodationRate?: unknown;
    transportRate?: unknown;
    notes?: unknown;
  };
  const patch: Partial<typeof overseasAllowancesTable.$inferInsert> = {};
  if (typeof mealRate === "number" && mealRate >= 0) patch.mealRate = mealRate;
  if (typeof accommodationRate === "number" && accommodationRate >= 0) patch.accommodationRate = accommodationRate;
  if (typeof transportRate === "number" && transportRate >= 0) patch.transportRate = transportRate;
  if (typeof notes === "string") patch.notes = notes.trim() || null;
  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: "At least one field (mealRate, accommodationRate, transportRate, notes) is required" });
    return;
  }
  const [updated] = await db
    .update(overseasAllowancesTable)
    .set(patch)
    .where(eq(overseasAllowancesTable.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "ບໍ່ພົບຂໍ້ມູນ" });
    return;
  }
  res.json(updated);
}

async function lookupOverseasAllowance(req: Request, res: Response): Promise<void> {
  const { country, level } = req.query as { country?: string; level?: string };
  if (!country || country.trim().length === 0) {
    res.status(400).json({ error: "country query param is required" });
    return;
  }
  const lvl = Number(level);
  if (!level || !Number.isInteger(lvl) || lvl <= 0) {
    res.status(400).json({ error: "level query param must be a positive integer" });
    return;
  }
  const [row] = await db
    .select()
    .from(overseasAllowancesTable)
    .where(and(eq(overseasAllowancesTable.country, country.trim()), eq(overseasAllowancesTable.level, lvl)))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "ບໍ່ພົບຂໍ້ມູນ" });
    return;
  }
  res.json(row);
}

async function deleteOverseasAllowance(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(overseasAllowancesTable)
    .where(eq(overseasAllowancesTable.id, id))
    .returning({ id: overseasAllowancesTable.id });
  if (!deleted) {
    res.status(404).json({ error: "ບໍ່ພົບຂໍ້ມູນ" });
    return;
  }
  res.sendStatus(204);
}

// ── Legacy overseas allowance paths (/overseas-allowances) ───────────────────

router.get("/overseas-allowances/lookup", requireAuth, lookupOverseasAllowance);
router.get("/overseas-allowances", requireAuth, listOverseasAllowances);
router.post("/overseas-allowances", requireAuth, requireAdminOrSuperAdmin, createOverseasAllowance);
router.patch("/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, patchOverseasAllowance);
router.delete("/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, deleteOverseasAllowance);

// Keep legacy PUT for backward compatibility (SUPER_ADMIN only)
router.put(
  "/overseas-allowances/:id",
  requireAuth,
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    const { mealRate } = req.body as { mealRate?: unknown };
    if (isNaN(id) || typeof mealRate !== "number" || mealRate < 0) {
      res.status(400).json({ error: "ຂໍ້ມູນບໍ່ຖືກຕ້ອງ" });
      return;
    }
    const [updated] = await db
      .update(overseasAllowancesTable)
      .set({ mealRate })
      .where(eq(overseasAllowancesTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "ບໍ່ພົບຂໍ້ມູນ" });
      return;
    }
    res.json(updated);
  },
);

// ── Admin master-data paths (/admin/master-data/overseas-allowances) ──────────

router.get("/admin/master-data/overseas-allowances", requireAuth, requireAdminOrSuperAdmin, listOverseasAllowances);
router.post("/admin/master-data/overseas-allowances", requireAuth, requireAdminOrSuperAdmin, createOverseasAllowance);
router.patch("/admin/master-data/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, patchOverseasAllowance);
router.delete("/admin/master-data/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, deleteOverseasAllowance);

// ── Domestic allowances (via employee_levels) ─────────────────────────────────
// Super-admin alias so the allowances page can read/write domestic rates
// without being blocked by the ADMIN-only guard on /api/employee-levels.

router.get("/domestic-allowances", requireAuth, requireSuperAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(employeeLevelsTable)
    .orderBy(asc(employeeLevelsTable.levelNumber));
  res.json(rows);
});

router.put(
  "/domestic-allowances/:id",
  requireAuth,
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    const { perDiemRate, accommodationRate } = req.body as {
      perDiemRate?: unknown;
      accommodationRate?: unknown;
    };
    if (
      isNaN(id) ||
      typeof perDiemRate !== "number" ||
      typeof accommodationRate !== "number" ||
      perDiemRate < 0 ||
      accommodationRate < 0
    ) {
      res.status(400).json({ error: "ຂໍ້ມູນບໍ່ຖືກຕ້ອງ" });
      return;
    }
    const [updated] = await db
      .update(employeeLevelsTable)
      .set({ perDiemRate, accommodationRate })
      .where(eq(employeeLevelsTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "ບໍ່ພົບຂໍ້ມູນ" });
      return;
    }
    res.json(updated);
  },
);

export default router;
