import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, asc } from "drizzle-orm";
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

// ── Overseas allowances (meals only, USD) ─────────────────────────────────────

router.get("/overseas-allowances", requireAuth, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(overseasAllowancesTable)
    .orderBy(asc(overseasAllowancesTable.country), asc(overseasAllowancesTable.level));
  res.json(rows);
});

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
