import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, asc } from "drizzle-orm";
import { db, employeeLevelsTable, usersTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { MSG_ADMIN_ONLY } from "../lib/messages";
import { msg } from "../lib/locale";

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_ADMIN_ONLY) });
    return;
  }
  next();
}

const router: IRouter = Router();

const VALID_ROOM_TYPES = ["SHARED_BY_GENDER", "PRIVATE"] as const;
type RoomType = (typeof VALID_ROOM_TYPES)[number];
function isValidRoomType(v: unknown): v is RoomType {
  return typeof v === "string" && (VALID_ROOM_TYPES as readonly string[]).includes(v);
}

// ── Handlers ──────────────────────────────────────────────────────────────────

async function listLevels(_req: Request, res: Response): Promise<void> {
  const levels = await db
    .select()
    .from(employeeLevelsTable)
    .orderBy(asc(employeeLevelsTable.id));
  res.json(levels);
}

async function createLevel(req: Request, res: Response): Promise<void> {
  const { levelName, levelNumber, perDiemRate, accommodationRate, roomType } = req.body as {
    levelName?: unknown;
    levelNumber?: unknown;
    perDiemRate?: unknown;
    accommodationRate?: unknown;
    roomType?: unknown;
  };
  if (typeof levelName !== "string" || levelName.trim() === "") {
    res.status(400).json({ error: "levelName (string) is required" });
    return;
  }
  if (perDiemRate !== undefined && (typeof perDiemRate !== "number" || perDiemRate < 0)) {
    res.status(400).json({ error: "perDiemRate must be a non-negative number" });
    return;
  }
  if (accommodationRate !== undefined && (typeof accommodationRate !== "number" || accommodationRate < 0)) {
    res.status(400).json({ error: "accommodationRate must be a non-negative number" });
    return;
  }
  if (roomType !== undefined && !isValidRoomType(roomType)) {
    res.status(400).json({ error: "roomType must be one of SHARED_BY_GENDER, PRIVATE" });
    return;
  }
  // Rates are managed in /admin/allowances; default to 0 when omitted here.
  const insertValues: typeof employeeLevelsTable.$inferInsert = {
    levelName: levelName.trim(),
    perDiemRate: typeof perDiemRate === "number" ? perDiemRate : 0,
    accommodationRate: typeof accommodationRate === "number" ? accommodationRate : 0,
  };
  if (typeof levelNumber === "number" && Number.isInteger(levelNumber) && levelNumber >= 0) {
    insertValues.levelNumber = levelNumber;
  }
  if (isValidRoomType(roomType)) {
    insertValues.roomType = roomType;
  }
  const [created] = await db
    .insert(employeeLevelsTable)
    .values(insertValues)
    .returning();
  res.status(201).json(created);
}

async function patchLevel(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as {
    levelName?: unknown;
    levelNumber?: unknown;
    perDiemRate?: unknown;
    accommodationRate?: unknown;
    roomType?: unknown;
  };
  if (body.roomType !== undefined && !isValidRoomType(body.roomType)) {
    res.status(400).json({ error: "roomType must be one of SHARED_BY_GENDER, PRIVATE" });
    return;
  }
  const patch: Record<string, unknown> = {};
  if (typeof body.levelName === "string" && body.levelName.trim().length > 0) {
    patch.levelName = body.levelName.trim();
  }
  if (typeof body.levelNumber === "number" && Number.isInteger(body.levelNumber) && body.levelNumber >= 0) {
    patch.levelNumber = body.levelNumber;
  }
  if (typeof body.perDiemRate === "number" && body.perDiemRate >= 0) {
    patch.perDiemRate = body.perDiemRate;
  }
  if (typeof body.accommodationRate === "number" && body.accommodationRate >= 0) {
    patch.accommodationRate = body.accommodationRate;
  }
  if (isValidRoomType(body.roomType)) {
    patch.roomType = body.roomType;
  }
  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: "At least one field must be provided: levelName, levelNumber, perDiemRate, accommodationRate, roomType" });
    return;
  }
  const [updated] = await db
    .update(employeeLevelsTable)
    .set(patch)
    .where(eq(employeeLevelsTable.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Level not found" });
    return;
  }
  res.json(updated);
}

async function deleteLevel(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const referenced = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.employeeLevelId, id))
    .limit(1);
  if (referenced.length > 0) {
    res.status(409).json({ error: "Cannot delete: this level is assigned to one or more users" });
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
}

// ── Legacy paths (/employee-levels) ──────────────────────────────────────────

router.get("/employee-levels", requireAuth, listLevels);
router.post("/employee-levels", requireAuth, requireAdmin, createLevel);
router.patch("/employee-levels/:id", requireAuth, requireAdmin, patchLevel);
router.delete("/employee-levels/:id", requireAuth, requireAdmin, deleteLevel);

// Keep legacy PUT for backward compatibility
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
    const body = req.body as {
      levelName?: unknown;
      levelNumber?: unknown;
      perDiemRate?: unknown;
      accommodationRate?: unknown;
      roomType?: unknown;
    };
    if (body.perDiemRate !== undefined && (typeof body.perDiemRate !== "number" || body.perDiemRate < 0)) {
      res.status(400).json({ error: "perDiemRate must be a non-negative number" });
      return;
    }
    if (body.accommodationRate !== undefined && (typeof body.accommodationRate !== "number" || body.accommodationRate < 0)) {
      res.status(400).json({ error: "accommodationRate must be a non-negative number" });
      return;
    }
    if (body.roomType !== undefined && !isValidRoomType(body.roomType)) {
      res.status(400).json({ error: "roomType must be one of SHARED_BY_GENDER, PRIVATE" });
      return;
    }
    const patch: Record<string, unknown> = {};
    if (typeof body.levelName === "string" && body.levelName.trim().length > 0) {
      patch.levelName = body.levelName.trim();
    }
    if (typeof body.levelNumber === "number" && Number.isInteger(body.levelNumber) && body.levelNumber >= 0) {
      patch.levelNumber = body.levelNumber;
    }
    if (typeof body.perDiemRate === "number" && body.perDiemRate >= 0) {
      patch.perDiemRate = body.perDiemRate;
    }
    if (typeof body.accommodationRate === "number" && body.accommodationRate >= 0) {
      patch.accommodationRate = body.accommodationRate;
    }
    if (isValidRoomType(body.roomType)) {
      patch.roomType = body.roomType;
    }
    if (Object.keys(patch).length === 0) {
      res.status(400).json({
        error: "At least one field must be provided: levelName, levelNumber, perDiemRate, accommodationRate, roomType",
      });
      return;
    }
    const [updated] = await db
      .update(employeeLevelsTable)
      .set(patch)
      .where(eq(employeeLevelsTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Level not found" });
      return;
    }
    res.json(updated);
  },
);

// ── Admin master-data paths (/admin/master-data/employee-levels) ──────────────

router.get("/admin/master-data/employee-levels", requireAuth, requireAdmin, listLevels);
router.post("/admin/master-data/employee-levels", requireAuth, requireAdmin, createLevel);
router.patch("/admin/master-data/employee-levels/:id", requireAuth, requireAdmin, patchLevel);
router.delete("/admin/master-data/employee-levels/:id", requireAuth, requireAdmin, deleteLevel);

export default router;
