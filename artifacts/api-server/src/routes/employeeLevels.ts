import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, asc } from "drizzle-orm";
import { db, employeeLevelsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.appUser?.role !== "ADMIN") {
    res.status(403).json({ error: "Admin ເທົ່ານັ້ນ" });
    return;
  }
  next();
}

const router: IRouter = Router();

router.get("/employee-levels", requireAuth, async (_req, res): Promise<void> => {
  const levels = await db
    .select()
    .from(employeeLevelsTable)
    .orderBy(asc(employeeLevelsTable.id));
  res.json(levels);
});

router.post(
  "/employee-levels",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { levelName, perDiemRate, accommodationRate } = req.body as {
      levelName?: unknown;
      perDiemRate?: unknown;
      accommodationRate?: unknown;
    };
    if (
      typeof levelName !== "string" ||
      levelName.trim() === "" ||
      typeof perDiemRate !== "number" ||
      typeof accommodationRate !== "number" ||
      perDiemRate < 0 ||
      accommodationRate < 0
    ) {
      res.status(400).json({ error: "levelName (string), perDiemRate and accommodationRate (non-negative numbers) are required" });
      return;
    }
    const [created] = await db
      .insert(employeeLevelsTable)
      .values({ levelName: levelName.trim(), perDiemRate, accommodationRate })
      .returning();
    res.status(201).json(created);
  },
);

router.delete(
  "/employee-levels/:id",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [deleted] = await db
      .delete(employeeLevelsTable)
      .where(eq(employeeLevelsTable.id, id))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Level not found" });
      return;
    }
    res.json(deleted);
  },
);

router.put(
  "/employee-levels/:id",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const { perDiemRate, accommodationRate } = req.body as {
      perDiemRate?: unknown;
      accommodationRate?: unknown;
    };
    if (
      typeof perDiemRate !== "number" ||
      typeof accommodationRate !== "number" ||
      perDiemRate < 0 ||
      accommodationRate < 0
    ) {
      res
        .status(400)
        .json({ error: "perDiemRate and accommodationRate must be non-negative numbers" });
      return;
    }
    const [updated] = await db
      .update(employeeLevelsTable)
      .set({ perDiemRate, accommodationRate })
      .where(eq(employeeLevelsTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Level not found" });
      return;
    }
    res.json(updated);
  },
);

export default router;
