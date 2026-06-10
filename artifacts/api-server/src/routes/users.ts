import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, asc, and, ne, gt } from "drizzle-orm";
import { Readable } from "stream";
import { db, usersTable, employeeLevelsTable } from "@workspace/db";
import {
  GetCurrentUserResponse,
  UpdateCurrentUserBody,
  UpdateCurrentUserResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { ObjectStorageService, ObjectNotFoundError, parseUploadOwnerId } from "../lib/objectStorage";

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.appUser?.role !== "ADMIN") {
    res.status(403).json({ error: "Admin ເທົ່ານັ້ນ" });
    return;
  }
  next();
}

const ALLOWED_ROLES = new Set(["EMPLOYEE", "MANAGER", "FINANCE", "ADMIN"]);

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

function serializeUser(user: typeof usersTable.$inferSelect) {
  return {
    id: user.id,
    clerkUserId: user.clerkUserId,
    employeeCode: user.employeeCode,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    status: user.status as "PENDING" | "ACTIVE",
    department: user.department,
    position: user.position,
    phone: user.phone ?? null,
    avatarUrl: user.avatarUrl ?? null,
    languagePreference: user.languagePreference ?? null,
    defaultExchangeRates: user.defaultExchangeRates ?? null,
  };
}

router.get("/me", requireAuth, async (req, res): Promise<void> => {
  res.json(GetCurrentUserResponse.parse(serializeUser(req.appUser!)));
});

router.patch("/me", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = UpdateCurrentUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { role: _ignoredRole, avatarUrl, ...rest } = parsed.data;

  // If a new avatarUrl/objectPath is provided, validate the uploader owns it.
  // Reject both non-upload paths (uploadOwnerId === null) and paths owned by another user.
  let resolvedAvatarUrl: string | undefined = undefined;
  if (avatarUrl !== undefined) {
    const uploadOwnerId = parseUploadOwnerId(avatarUrl);
    if (uploadOwnerId === null || uploadOwnerId !== req.appUser!.id) {
      res.status(403).json({ error: "avatarUrl must be an owner-scoped upload path for the current user" });
      return;
    }
    resolvedAvatarUrl = avatarUrl;
  }

  const updateData: Partial<typeof usersTable.$inferInsert> = { ...rest };
  if (resolvedAvatarUrl !== undefined) {
    updateData.avatarUrl = resolvedAvatarUrl;
  }

  const [updated] = await db
    .update(usersTable)
    .set(updateData)
    .where(eq(usersTable.id, req.appUser!.id))
    .returning();

  res.json(UpdateCurrentUserResponse.parse(serializeUser(updated)));
});

/**
 * POST /me/avatar
 *
 * Finalize an avatar upload: validate the objectPath is owned by the current
 * user, persist it as the user's avatarUrl, and return the updated user.
 */
router.post("/me/avatar", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const { objectPath } = req.body ?? {};
  if (typeof objectPath !== "string" || !objectPath) {
    res.status(400).json({ error: "objectPath is required" });
    return;
  }

  const uploadOwnerId = parseUploadOwnerId(objectPath);
  if (uploadOwnerId === null || uploadOwnerId !== req.appUser!.id) {
    res.status(403).json({ error: "objectPath must be an owner-scoped upload path for the current user" });
    return;
  }

  const [updated] = await db
    .update(usersTable)
    .set({ avatarUrl: objectPath })
    .where(eq(usersTable.id, req.appUser!.id))
    .returning();

  res.json(UpdateCurrentUserResponse.parse(serializeUser(updated)));
});

/**
 * GET /me/avatar
 *
 * Serve the current user's avatar image from object storage.
 * Falls back to 404 if no avatar has been uploaded yet.
 */
router.get("/me/avatar", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const user = req.appUser!;
  const avatarObjectPath = user.avatarUrl;

  if (!avatarObjectPath || !avatarObjectPath.startsWith("/objects/")) {
    res.status(404).json({ error: "No avatar uploaded" });
    return;
  }

  try {
    const objectFile = await objectStorageService.getObjectEntityFile(avatarObjectPath);
    const response = await objectStorageService.downloadObject(objectFile, 300);

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Avatar not found" });
      return;
    }
    req.log.error({ err: error }, "Error serving avatar");
    res.status(500).json({ error: "Failed to serve avatar" });
  }
});

router.get("/admin/users", requireAuth, requireAdmin, async (_req, res): Promise<void> => {
  const users = await db
    .select({
      id: usersTable.id,
      employeeCode: usersTable.employeeCode,
      fullName: usersTable.fullName,
      email: usersTable.email,
      role: usersTable.role,
      status: usersTable.status,
      department: usersTable.department,
      createdAt: usersTable.createdAt,
      employeeLevelId: usersTable.employeeLevelId,
      levelName: employeeLevelsTable.levelName,
    })
    .from(usersTable)
    .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id))
    .orderBy(asc(usersTable.id));
  res.json(users);
});

router.patch(
  "/admin/users/:userId/status",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    const { status } = req.body as { status?: unknown };
    if (status !== "PENDING" && status !== "ACTIVE") {
      res.status(400).json({ error: "status must be PENDING or ACTIVE" });
      return;
    }
    const [updated] = await db
      .update(usersTable)
      .set({ status })
      .where(eq(usersTable.id, userId))
      .returning({
        id: usersTable.id,
        employeeCode: usersTable.employeeCode,
        fullName: usersTable.fullName,
        email: usersTable.email,
        role: usersTable.role,
        status: usersTable.status,
        department: usersTable.department,
        createdAt: usersTable.createdAt,
        employeeLevelId: usersTable.employeeLevelId,
      });
    if (!updated) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json(updated);
  },
);

router.patch(
  "/admin/users/:userId/level",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    const { employeeLevelId } = req.body as { employeeLevelId?: unknown };
    const levelId =
      employeeLevelId === null || employeeLevelId === undefined
        ? null
        : Number(employeeLevelId);
    if (levelId !== null && (!Number.isInteger(levelId) || levelId <= 0)) {
      res.status(400).json({ error: "employeeLevelId must be a positive integer or null" });
      return;
    }
    const [updated] = await db
      .update(usersTable)
      .set({ employeeLevelId: levelId })
      .where(eq(usersTable.id, userId))
      .returning({
        id: usersTable.id,
        employeeCode: usersTable.employeeCode,
        fullName: usersTable.fullName,
        email: usersTable.email,
        role: usersTable.role,
        department: usersTable.department,
        createdAt: usersTable.createdAt,
        employeeLevelId: usersTable.employeeLevelId,
      });
    if (!updated) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    const [withLevel] = await db
      .select({
        id: usersTable.id,
        employeeCode: usersTable.employeeCode,
        fullName: usersTable.fullName,
        email: usersTable.email,
        role: usersTable.role,
        department: usersTable.department,
        createdAt: usersTable.createdAt,
        employeeLevelId: usersTable.employeeLevelId,
        levelName: employeeLevelsTable.levelName,
      })
      .from(usersTable)
      .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id))
      .where(eq(usersTable.id, userId));
    res.json(withLevel ?? updated);
  },
);

router.patch(
  "/admin/users/:userId/role",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    if (userId === req.appUser!.id) {
      res.status(403).json({ error: "You cannot change your own role" });
      return;
    }
    const { role } = req.body as { role?: unknown };
    if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) {
      res.status(400).json({ error: "role must be EMPLOYEE, MANAGER, FINANCE, or ADMIN" });
      return;
    }
    if (role !== "ADMIN") {
      const remainingAdmins = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.role, "ADMIN"), ne(usersTable.id, userId)));
      if (remainingAdmins.length === 0) {
        res.status(409).json({ error: "Cannot demote the last admin" });
        return;
      }
    }
    const [updated] = await db
      .update(usersTable)
      .set({ role })
      .where(eq(usersTable.id, userId))
      .returning({
        id: usersTable.id,
        employeeCode: usersTable.employeeCode,
        fullName: usersTable.fullName,
        email: usersTable.email,
        role: usersTable.role,
        department: usersTable.department,
        createdAt: usersTable.createdAt,
      });
    if (!updated) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json(updated);
  },
);

router.delete(
  "/admin/users/:userId",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    if (userId === req.appUser!.id) {
      res.status(403).json({ error: "ທ່ານບໍ່ສາມາດລຶບບັນຊີຕົນເອງໄດ້" });
      return;
    }
    const [target] = await db
      .select({ id: usersTable.id, role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (!target) {
      res.status(404).json({ error: "ບໍ່ພົບຜູ້ໃຊ້" });
      return;
    }
    // Prevent deleting last admin
    if (target.role === "ADMIN") {
      const remainingAdmins = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.role, "ADMIN"), ne(usersTable.id, userId)));
      if (remainingAdmins.length === 0) {
        res.status(409).json({ error: "ບໍ່ສາມາດລຶບ Admin ຄົນສຸດທ້າຍໄດ້" });
        return;
      }
    }
    await db.delete(usersTable).where(eq(usersTable.id, userId));
    res.sendStatus(204);
  },
);

router.get("/users/levels", requireAuth, async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      levelNumber: employeeLevelsTable.levelNumber,
      levelName: employeeLevelsTable.levelName,
      perDiemRate: employeeLevelsTable.perDiemRate,
      accommodationRate: employeeLevelsTable.accommodationRate,
    })
    .from(employeeLevelsTable)
    .where(gt(employeeLevelsTable.levelNumber, 0))
    .orderBy(asc(employeeLevelsTable.levelNumber));
  res.json(rows);
});

router.get("/users/list", requireAuth, async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: usersTable.id,
      fullName: usersTable.fullName,
      employeeCode: usersTable.employeeCode,
      role: usersTable.role,
      status: usersTable.status,
      levelNumber: employeeLevelsTable.levelNumber,
      perDiemRate: employeeLevelsTable.perDiemRate,
      accommodationRate: employeeLevelsTable.accommodationRate,
    })
    .from(usersTable)
    .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id))
    .where(eq(usersTable.status, "ACTIVE"))
    .orderBy(asc(usersTable.fullName));
  res.json(
    rows.map((u) => ({
      ...u,
      levelNumber: u.levelNumber ?? null,
      perDiemRate: u.perDiemRate ?? 0,
      accommodationRate: u.accommodationRate ?? 0,
    })),
  );
});

export default router;
