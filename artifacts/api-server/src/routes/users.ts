import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, asc, and, ne, gt, notInArray, or, not, ilike, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { Readable } from "stream";
import { db, usersTable, employeeLevelsTable } from "@workspace/db";
import {
  GetCurrentUserResponse,
  UpdateCurrentUserBody,
  UpdateCurrentUserResponse,
} from "@workspace/api-zod";
import { clerkClient } from "@clerk/express";
import { requireAuth } from "../lib/auth";
import {
  MSG_ADMIN_ONLY,
  MSG_SUPER_ADMIN_ONLY,
  MSG_EMAIL_ALREADY_EXISTS,
  MSG_EMAIL_ALREADY_EXISTS_IN_CLERK,
  MSG_CANNOT_CREATE_ROLE,
  MSG_CANNOT_ASSIGN_ROLE,
  MSG_CANNOT_CHANGE_LAST_ADMIN,
  MSG_CANNOT_DEACTIVATE_LAST_ADMIN,
  MSG_CANNOT_DELETE_OWN_ACCOUNT,
  MSG_USER_NOT_FOUND,
  MSG_PASSWORD_REJECTED,
  MSG_ACCOUNT_CREATION_FAILED,
  MSG_PASSWORD_MIN_LENGTH,
} from "../lib/messages";
import { msg } from "../lib/locale";
import { isExternalUser } from "../constants/external";
import { isAllowedDepartment, isAllowedDepartmentUpdate } from "@workspace/external";
import { ObjectStorageService, ObjectNotFoundError, parseUploadOwnerId } from "../lib/objectStorage";

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_ADMIN_ONLY) });
    return;
  }
  next();
}

const SUPER_ADMIN_ASSIGNABLE_ROLES = new Set(["EMPLOYEE", "PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"]);

// Exclude synthetic test/E2E/mock accounts from user-facing lists. Rows are kept
// in the DB for referential integrity but must never appear in the UI.
//
// coalesce() is required for NULL safety: both email and clerkUserId are nullable.
// Without it, NULL ILIKE pattern → NULL, and NOT(NULL) → NULL, which would silently
// drop legitimate users who have no email address from the results.
const syntheticUserFilter = not(
  or(
    ilike(sql`coalesce(${usersTable.email}, '')`, "%@example.com"),
    ilike(sql`coalesce(${usersTable.clerkUserId}, '')`, "mock\\_%"),
    ilike(sql`coalesce(${usersTable.clerkUserId}, '')`, "e2e-%"),
    ilike(sql`coalesce(${usersTable.clerkUserId}, '')`, "e2e\\_%"),
  )!,
);

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

function serializeUser(user: typeof usersTable.$inferSelect) {
  return {
    id: user.id,
    clerkUserId: user.clerkUserId,
    employeeCode: user.employeeCode,
    fullName: user.fullName,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    nickName: user.nickName ?? null,
    email: user.email,
    role: user.role,
    status: user.status as "PENDING" | "ACTIVE" | "DEACTIVATED",
    needsProfileUpdate: user.needsProfileUpdate ?? false,
    department: user.department,
    position: user.position,
    phone: user.phone ?? null,
    avatarUrl: user.avatarUrl ?? null,
    languagePreference: user.languagePreference ?? null,
    gender: (user.gender ?? "UNSPECIFIED") as "MALE" | "FEMALE" | "UNSPECIFIED",
    defaultExchangeRates: user.defaultExchangeRates ?? null,
    isExternal: isExternalUser(user),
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

  // Allow re-saving the user's unchanged current department even if it was
  // since renamed/removed from the shared DEPARTMENTS list, so legacy values
  // can never block unrelated profile edits (client re-sends full payload).
  if (
    rest.department !== undefined &&
    !isAllowedDepartmentUpdate(rest.department, req.appUser!.department)
  ) {
    res.status(422).json({ error: "department must be one of the known departments" });
    return;
  }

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
  // Normalize department before persisting so stored values always match the
  // canonical DEPARTMENTS entries exactly (trimmed; empty clears to null).
  if (rest.department !== undefined) {
    updateData.department = rest.department.trim() || null;
  }
  if (resolvedAvatarUrl !== undefined) {
    updateData.avatarUrl = resolvedAvatarUrl;
  }
  // Submitting a real name clears the "needs profile update" prompt flag.
  if (rest.fullName !== undefined && rest.fullName.trim() !== "") {
    updateData.needsProfileUpdate = false;
  }
  // Self-signup accounts (employee AND external/personal) stay PENDING after
  // completing onboarding — an admin must approve them from the admin users
  // page. Profile completion must therefore never flip status to ACTIVE here.
  // Admin-created accounts are inserted as ACTIVE directly and are unaffected.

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
      nodeStream.on("error", (streamErr) => {
        req.log.error({ err: streamErr }, "Stream error serving avatar");
        if (!res.headersSent) res.status(500).json({ error: "Stream error" });
        else res.destroy(streamErr);
      });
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

/**
 * GET /users/:id/avatar
 *
 * Serve any user's avatar image from object storage (authenticated). Lets a
 * shared external viewer see the trip owner's avatar, and vice-versa. Avatars
 * are not sensitive, so any signed-in user may load them; a missing avatar 404s.
 */
router.get("/users/:id/avatar", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid user id" });
    return;
  }

  const [target] = await db
    .select({ avatarUrl: usersTable.avatarUrl })
    .from(usersTable)
    .where(eq(usersTable.id, id))
    .limit(1);

  const avatarObjectPath = target?.avatarUrl;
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
      nodeStream.on("error", (streamErr) => {
        req.log.error({ err: streamErr }, "Stream error serving user avatar");
        if (!res.headersSent) res.status(500).json({ error: "Stream error" });
        else res.destroy(streamErr);
      });
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Avatar not found" });
      return;
    }
    req.log.error({ err: error }, "Error serving user avatar");
    res.status(500).json({ error: "Failed to serve user avatar" });
  }
});

router.get("/admin/users", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const isSA = req.appUser!.role === "SUPER_ADMIN";

  const selectFields = {
    id: usersTable.id,
    clerkUserId: usersTable.clerkUserId,
    employeeCode: usersTable.employeeCode,
    fullName: usersTable.fullName,
    firstName: usersTable.firstName,
    lastName: usersTable.lastName,
    nickName: usersTable.nickName,
    gender: usersTable.gender,
    email: usersTable.email,
    role: usersTable.role,
    status: usersTable.status,
    department: usersTable.department,
    position: usersTable.position,
    createdAt: usersTable.createdAt,
    employeeLevelId: usersTable.employeeLevelId,
    levelName: employeeLevelsTable.levelName,
  };

  // Exclude synthetic test/E2E/mock accounts from all admin views (including
  // Super Admin) via the shared module-level filter.
  const syntheticFilter = syntheticUserFilter;

  const baseQuery = db
    .select(selectFields)
    .from(usersTable)
    .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id));

  // Regular admins cannot see deactivated users; super admins see all statuses.
  // Both branches exclude synthetic accounts.
  const users = isSA
    ? await baseQuery.where(syntheticFilter).orderBy(asc(usersTable.id))
    : await baseQuery
        .where(and(notInArray(usersTable.status, ["DEACTIVATED"]), syntheticFilter))
        .orderBy(asc(usersTable.id));

  res.json(users);
});

// POST /admin/users/create — create a real Clerk account + local DB record.
// Available to ADMIN and SUPER_ADMIN (both are top-tier in production).
// Password is set directly so the user can log in immediately without an invite email.
router.post("/admin/users/create", requireAuth, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const { email, password, fullName, firstName, lastName, nickName, gender, role, employeeLevelId, department } = req.body as {
    email?: unknown;
    password?: unknown;
    fullName?: unknown;
    firstName?: unknown;
    lastName?: unknown;
    nickName?: unknown;
    gender?: unknown;
    role?: unknown;
    employeeLevelId?: unknown;
    department?: unknown;
  };

  if (typeof email !== "string" || email.trim() === "") {
    res.status(400).json({ error: "email is required" });
    return;
  }
  if (typeof password !== "string" || password.length < 8) {
    res.status(400).json({ error: msg(req, MSG_PASSWORD_MIN_LENGTH) });
    return;
  }
  // Compose fullName from first + last when provided; otherwise fall back to the
  // explicit fullName field (kept for backward compatibility).
  const firstNameStr = typeof firstName === "string" ? firstName.trim() : "";
  const lastNameStr = typeof lastName === "string" ? lastName.trim() : "";
  const composedFullName = `${firstNameStr} ${lastNameStr}`.trim();
  const resolvedFullName =
    composedFullName !== ""
      ? composedFullName
      : typeof fullName === "string"
        ? fullName.trim()
        : "";
  if (resolvedFullName === "") {
    res.status(400).json({ error: "fullName is required" });
    return;
  }
  if (
    gender !== undefined &&
    gender !== "MALE" &&
    gender !== "FEMALE" &&
    gender !== "UNSPECIFIED"
  ) {
    res.status(400).json({ error: "gender must be MALE, FEMALE, or UNSPECIFIED" });
    return;
  }
  const nickNameStr = typeof nickName === "string" ? nickName.trim() : "";
  const callerRole = req.appUser!.role;
  const allowedRoles: readonly string[] =
    callerRole === "SUPER_ADMIN"
      ? ["EMPLOYEE", "PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"]
      : ["EMPLOYEE", "PRESIDENT", "FINANCE"];
  if (typeof role !== "string" || !allowedRoles.includes(role)) {
    res.status(403).json({ error: msg(req, MSG_CANNOT_CREATE_ROLE) });
    return;
  }
  const levelId = employeeLevelId == null ? null : Number(employeeLevelId);
  if (levelId !== null && (!Number.isInteger(levelId) || levelId <= 0)) {
    res.status(400).json({ error: "employeeLevelId must be a positive integer or null" });
    return;
  }
  if (department !== undefined && department !== null) {
    if (typeof department !== "string") {
      res.status(400).json({ error: "department must be a string or null" });
      return;
    }
    if (!isAllowedDepartment(department)) {
      res.status(422).json({ error: "department must be one of the known departments" });
      return;
    }
  }
  const normalizedEmail = email.trim().toLowerCase();

  // Check DB for duplicate first (fast, avoids unnecessary Clerk call)
  const [existingDb] = await db
    .select({ id: usersTable.id, status: usersTable.status, clerkUserId: usersTable.clerkUserId })
    .from(usersTable)
    .where(ilike(usersTable.email, normalizedEmail));
  if (existingDb) {
    // A previously deleted (soft-deleted → DEACTIVATED) account can be re-created
    // by an admin with the same email: reactivate the existing record. This reuses
    // the existing Clerk account (its email is still registered) and preserves all
    // historical references (expenses, trips, etc.). Active/pending emails still block.
    if (existingDb.status === "DEACTIVATED") {
      const reNameParts = resolvedFullName.split(/\s+/);
      const reClerkFirstName = firstNameStr || reNameParts[0] || resolvedFullName;
      const reClerkLastName = lastNameStr || reNameParts.slice(1).join(" ") || undefined;
      // Refresh the Clerk account's credentials/name to the new values.
      try {
        if (existingDb.clerkUserId) {
          await clerkClient.users.updateUser(existingDb.clerkUserId, {
            password,
            firstName: reClerkFirstName,
            lastName: reClerkLastName,
            skipPasswordChecks: false,
          });
        }
      } catch (err: unknown) {
        const clerkErr = err as {
          status?: number;
          clerkError?: boolean;
          errors?: Array<{ code?: string; message?: string; longMessage?: string }>;
        };
        if (clerkErr.clerkError || clerkErr.status === 422 || clerkErr.status === 400) {
          const firstErr = clerkErr.errors?.[0];
          const code = firstErr?.code ?? "";
          if (code.includes("password") || code.includes("pwned") || code.includes("weak")) {
            res.status(400).json({ error: firstErr?.longMessage ?? firstErr?.message ?? msg(req, MSG_PASSWORD_REJECTED) });
          } else {
            res.status(400).json({ error: firstErr?.longMessage ?? firstErr?.message ?? msg(req, MSG_ACCOUNT_CREATION_FAILED) });
          }
          return;
        }
        throw err;
      }

      await db
        .update(usersTable)
        .set({
          fullName: resolvedFullName,
          firstName: firstNameStr || null,
          lastName: lastNameStr || null,
          nickName: nickNameStr || null,
          gender: typeof gender === "string" ? gender : "UNSPECIFIED",
          role,
          status: "ACTIVE",
          employeeLevelId: levelId,
          department: typeof department === "string" && department.trim() ? department.trim() : null,
        })
        .where(eq(usersTable.id, existingDb.id));

      const [reactivated] = await db
        .select({
          id: usersTable.id,
          clerkUserId: usersTable.clerkUserId,
          employeeCode: usersTable.employeeCode,
          fullName: usersTable.fullName,
          firstName: usersTable.firstName,
          lastName: usersTable.lastName,
          nickName: usersTable.nickName,
          gender: usersTable.gender,
          email: usersTable.email,
          role: usersTable.role,
          status: usersTable.status,
          department: usersTable.department,
          position: usersTable.position,
          createdAt: usersTable.createdAt,
          employeeLevelId: usersTable.employeeLevelId,
          levelName: employeeLevelsTable.levelName,
        })
        .from(usersTable)
        .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id))
        .where(eq(usersTable.id, existingDb.id));
      res.status(201).json(reactivated);
      return;
    }
    res.status(409).json({ error: msg(req, MSG_EMAIL_ALREADY_EXISTS) });
    return;
  }

  // Step 1: Create Clerk user with real password
  let clerkUserId: string;
  try {
    // Prefer the explicit first/last name; fall back to splitting fullName.
    const nameParts = resolvedFullName.split(/\s+/);
    const clerkFirstName = firstNameStr || nameParts[0] || resolvedFullName;
    const clerkLastName = lastNameStr || nameParts.slice(1).join(" ") || undefined;
    const clerkUser = await clerkClient.users.createUser({
      emailAddress: [normalizedEmail],
      password,
      firstName: clerkFirstName,
      lastName: clerkLastName,
      skipPasswordChecks: false,
    });
    clerkUserId = clerkUser.id;
  } catch (err: unknown) {
    const clerkErr = err as {
      status?: number;
      clerkError?: boolean;
      errors?: Array<{ code?: string; message?: string; longMessage?: string }>;
    };
    if (clerkErr.clerkError || clerkErr.status === 422 || clerkErr.status === 400) {
      const firstErr = clerkErr.errors?.[0];
      const code = firstErr?.code ?? "";
      if (code.includes("taken") || code.includes("duplicate")) {
        res.status(409).json({ error: msg(req, MSG_EMAIL_ALREADY_EXISTS_IN_CLERK) });
      } else if (code.includes("password") || code.includes("pwned") || code.includes("weak")) {
        res.status(400).json({ error: firstErr?.longMessage ?? firstErr?.message ?? msg(req, MSG_PASSWORD_REJECTED) });
      } else {
        res.status(400).json({ error: firstErr?.longMessage ?? firstErr?.message ?? msg(req, MSG_ACCOUNT_CREATION_FAILED) });
      }
      return;
    }
    throw err;
  }

  // Step 2: Insert local DB record. On failure, roll back the Clerk user.
  let createdId: number;
  try {
    const [inserted] = await db
      .insert(usersTable)
      .values({
        clerkUserId,
        fullName: resolvedFullName,
        firstName: firstNameStr || null,
        lastName: lastNameStr || null,
        nickName: nickNameStr || null,
        gender: typeof gender === "string" ? gender : "UNSPECIFIED",
        email: normalizedEmail,
        role,
        status: "ACTIVE",
        employeeLevelId: levelId,
        department: typeof department === "string" && department.trim() ? department.trim() : null,
      })
      .returning({ id: usersTable.id });
    createdId = inserted.id;
    const employeeCode = `EMP-${createdId.toString().padStart(3, "0")}`;
    await db.update(usersTable).set({ employeeCode }).where(eq(usersTable.id, createdId));
  } catch (dbErr) {
    // Best-effort rollback: delete Clerk user to avoid orphan accounts
    try { await clerkClient.users.deleteUser(clerkUserId); } catch { /* ignore */ }
    throw dbErr;
  }

  const [withLevel] = await db
    .select({
      id: usersTable.id,
      clerkUserId: usersTable.clerkUserId,
      employeeCode: usersTable.employeeCode,
      fullName: usersTable.fullName,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      nickName: usersTable.nickName,
      gender: usersTable.gender,
      email: usersTable.email,
      role: usersTable.role,
      status: usersTable.status,
      department: usersTable.department,
      position: usersTable.position,
      createdAt: usersTable.createdAt,
      employeeLevelId: usersTable.employeeLevelId,
      levelName: employeeLevelsTable.levelName,
    })
    .from(usersTable)
    .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id))
    .where(eq(usersTable.id, createdId));
  res.status(201).json(withLevel);
});

router.post("/admin/users", requireAuth, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  if (req.appUser!.role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_SUPER_ADMIN_ONLY) });
    return;
  }
  const { fullName, email, role, employeeLevelId } = req.body as {
    fullName?: unknown;
    email?: unknown;
    role?: unknown;
    employeeLevelId?: unknown;
  };
  if (typeof fullName !== "string" || fullName.trim() === "") {
    res.status(400).json({ error: "fullName is required" });
    return;
  }
  if (typeof email !== "string" || email.trim() === "") {
    res.status(400).json({ error: "email is required" });
    return;
  }
  if (typeof role !== "string" || !SUPER_ADMIN_ASSIGNABLE_ROLES.has(role)) {
    res.status(400).json({ error: "role must be EMPLOYEE, MANAGER, FINANCE, ADMIN, or SUPER_ADMIN" });
    return;
  }
  const levelId = employeeLevelId == null ? null : Number(employeeLevelId);
  if (levelId !== null && (!Number.isInteger(levelId) || levelId <= 0)) {
    res.status(400).json({ error: "employeeLevelId must be a positive integer or null" });
    return;
  }
  // Check for duplicate email (case-insensitive — existing rows may have
  // mixed-case addresses stored before the lowercase-normalisation fix).
  const [existing] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(ilike(usersTable.email, email.trim()));
  if (existing) {
    res.status(409).json({ error: msg(req, MSG_EMAIL_ALREADY_EXISTS) });
    return;
  }
  const provisionalClerkId = `__provisioned_${randomUUID()}`;
  const [created] = await db
    .insert(usersTable)
    .values({
      clerkUserId: provisionalClerkId,
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      role,
      status: "ACTIVE",
      employeeLevelId: levelId,
    })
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
  const employeeCode = `EMP-${created.id.toString().padStart(3, "0")}`;
  const [withCode] = await db
    .update(usersTable)
    .set({ employeeCode })
    .where(eq(usersTable.id, created.id))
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
  // Fetch with levelName
  const [withLevel] = await db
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
    .where(eq(usersTable.id, withCode.id));
  res.status(201).json(withLevel);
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
    const isSA = req.appUser!.role === "SUPER_ADMIN";
    const allowedSet: readonly string[] = isSA
      ? ["EMPLOYEE", "PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"]
      : ["EMPLOYEE", "PRESIDENT", "FINANCE"];
    if (typeof role !== "string" || !allowedSet.includes(role)) {
      res.status(403).json({ error: msg(req, MSG_CANNOT_ASSIGN_ROLE) });
      return;
    }
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
      const remainingAdmins = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.role, "ADMIN"), ne(usersTable.id, userId)));
      const remainingSuperAdmins = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.role, "SUPER_ADMIN"), ne(usersTable.id, userId)));
      if (remainingAdmins.length === 0 && remainingSuperAdmins.length === 0) {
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

// Full edit of a user's profile (SUPER_ADMIN only). Lets an admin set the
// real Gmail of pre-seeded employees before they log in, so the email-linking
// logic in auth.ts links them automatically on first sign-in.
router.patch(
  "/admin/users/:userId",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    if (req.appUser!.role !== "SUPER_ADMIN") {
      res.status(403).json({ error: msg(req, MSG_SUPER_ADMIN_ONLY) });
      return;
    }
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    const body = req.body as {
      fullName?: unknown;
      firstName?: unknown;
      lastName?: unknown;
      nickName?: unknown;
      gender?: unknown;
      email?: unknown;
      role?: unknown;
      employeeLevelId?: unknown;
      department?: unknown;
      position?: unknown;
      status?: unknown;
    };

    const updateData: Partial<typeof usersTable.$inferInsert> = {};

    if (body.firstName !== undefined) {
      if (body.firstName !== null && typeof body.firstName !== "string") {
        res.status(400).json({ error: "firstName must be a string or null" });
        return;
      }
      updateData.firstName = body.firstName === null ? null : (body.firstName as string).trim() || null;
    }

    if (body.lastName !== undefined) {
      if (body.lastName !== null && typeof body.lastName !== "string") {
        res.status(400).json({ error: "lastName must be a string or null" });
        return;
      }
      updateData.lastName = body.lastName === null ? null : (body.lastName as string).trim() || null;
    }

    if (body.nickName !== undefined) {
      if (body.nickName !== null && typeof body.nickName !== "string") {
        res.status(400).json({ error: "nickName must be a string or null" });
        return;
      }
      updateData.nickName = body.nickName === null ? null : (body.nickName as string).trim() || null;
    }

    if (body.gender !== undefined) {
      if (body.gender !== "MALE" && body.gender !== "FEMALE" && body.gender !== "UNSPECIFIED") {
        res.status(400).json({ error: "gender must be MALE, FEMALE, or UNSPECIFIED" });
        return;
      }
      updateData.gender = body.gender;
    }

    if (body.fullName !== undefined) {
      if (typeof body.fullName !== "string" || body.fullName.trim() === "") {
        res.status(400).json({ error: "fullName must be a non-empty string" });
        return;
      }
      updateData.fullName = body.fullName.trim();
    }

    // When first/last name are provided, auto-compose fullName from them so the
    // canonical fullName stays in sync with the structured fields. An explicit
    // fullName is still accepted (handled above) for backward compatibility and
    // wins only when no first/last name is supplied.
    if (updateData.firstName !== undefined || updateData.lastName !== undefined) {
      const composed = `${updateData.firstName ?? ""} ${updateData.lastName ?? ""}`.trim();
      if (composed !== "") {
        updateData.fullName = composed;
      }
    }

    if (body.email !== undefined) {
      if (typeof body.email !== "string" || body.email.trim() === "") {
        res.status(400).json({ error: "email must be a non-empty string" });
        return;
      }
      const normalizedEmail = body.email.trim().toLowerCase();
      // Reject duplicates (case-insensitive), excluding the user being edited.
      const [dup] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(ilike(usersTable.email, normalizedEmail), ne(usersTable.id, userId)));
      if (dup) {
        res.status(409).json({ error: msg(req, MSG_EMAIL_ALREADY_EXISTS) });
        return;
      }
      updateData.email = normalizedEmail;
    }

    if (body.role !== undefined) {
      if (typeof body.role !== "string" || !SUPER_ADMIN_ASSIGNABLE_ROLES.has(body.role)) {
        res.status(400).json({ error: "role must be EMPLOYEE, PRESIDENT, FINANCE, ADMIN, or SUPER_ADMIN" });
        return;
      }
      updateData.role = body.role;
    }

    if (body.employeeLevelId !== undefined) {
      const levelId =
        body.employeeLevelId === null ? null : Number(body.employeeLevelId);
      if (levelId !== null && (!Number.isInteger(levelId) || levelId <= 0)) {
        res.status(400).json({ error: "employeeLevelId must be a positive integer or null" });
        return;
      }
      updateData.employeeLevelId = levelId;
    }

    // Whether the (string) department value still needs validation against the
    // target user's currently stored department — done after the target fetch
    // below, so an unchanged legacy department (renamed/removed from the shared
    // DEPARTMENTS list) can never 422 and block unrelated profile edits.
    let departmentNeedsLegacyCheck = false;
    if (body.department !== undefined) {
      if (body.department !== null && typeof body.department !== "string") {
        res.status(400).json({ error: "department must be a string or null" });
        return;
      }
      if (typeof body.department === "string" && !isAllowedDepartment(body.department)) {
        departmentNeedsLegacyCheck = true;
      }
      updateData.department = body.department === null ? null : (body.department as string).trim() || null;
    }

    if (body.position !== undefined) {
      if (body.position !== null && typeof body.position !== "string") {
        res.status(400).json({ error: "position must be a string or null" });
        return;
      }
      updateData.position = body.position === null ? null : (body.position as string).trim() || null;
    }

    if (body.status !== undefined) {
      if (body.status !== "PENDING" && body.status !== "ACTIVE" && body.status !== "DEACTIVATED") {
        res.status(400).json({ error: "status must be PENDING, ACTIVE, or DEACTIVATED" });
        return;
      }
      updateData.status = body.status;
    }

    if (Object.keys(updateData).length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    // Guard: don't allow demoting/deactivating the last admin via this route.
    const target = await db
      .select({ id: usersTable.id, role: usersTable.role, department: usersTable.department })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (target.length === 0) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    if (
      departmentNeedsLegacyCheck &&
      !isAllowedDepartmentUpdate(body.department as string, target[0].department)
    ) {
      res.status(422).json({ error: "department must be one of the known departments" });
      return;
    }
    const wasAdmin = target[0].role === "ADMIN" || target[0].role === "SUPER_ADMIN";
    const losesAdmin =
      (updateData.role !== undefined && updateData.role !== "ADMIN" && updateData.role !== "SUPER_ADMIN") ||
      updateData.status === "DEACTIVATED";
    if (wasAdmin && losesAdmin) {
      const remaining = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(
          and(
            or(eq(usersTable.role, "ADMIN"), eq(usersTable.role, "SUPER_ADMIN")),
            ne(usersTable.id, userId),
          ),
        );
      if (remaining.length === 0) {
        res.status(409).json({ error: msg(req, MSG_CANNOT_CHANGE_LAST_ADMIN) });
        return;
      }
    }

    await db.update(usersTable).set(updateData).where(eq(usersTable.id, userId));

    const [withLevel] = await db
      .select({
        id: usersTable.id,
        clerkUserId: usersTable.clerkUserId,
        employeeCode: usersTable.employeeCode,
        fullName: usersTable.fullName,
        firstName: usersTable.firstName,
        lastName: usersTable.lastName,
        nickName: usersTable.nickName,
        gender: usersTable.gender,
        email: usersTable.email,
        role: usersTable.role,
        status: usersTable.status,
        department: usersTable.department,
        position: usersTable.position,
        createdAt: usersTable.createdAt,
        employeeLevelId: usersTable.employeeLevelId,
        levelName: employeeLevelsTable.levelName,
      })
      .from(usersTable)
      .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id))
      .where(eq(usersTable.id, userId));
    res.json(withLevel);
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
      res.status(403).json({ error: msg(req, MSG_CANNOT_DELETE_OWN_ACCOUNT) });
      return;
    }
    const [target] = await db
      .select({ id: usersTable.id, role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (!target) {
      res.status(404).json({ error: msg(req, MSG_USER_NOT_FOUND) });
      return;
    }
    // Prevent deactivating the last admin/super-admin
    if (target.role === "ADMIN" || target.role === "SUPER_ADMIN") {
      const remainingAdmins = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.role, "ADMIN"), ne(usersTable.id, userId)));
      const remainingSuperAdmins = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.role, "SUPER_ADMIN"), ne(usersTable.id, userId)));
      if (remainingAdmins.length === 0 && remainingSuperAdmins.length === 0) {
        res.status(409).json({ error: msg(req, MSG_CANNOT_DEACTIVATE_LAST_ADMIN) });
        return;
      }
    }
    // Soft-delete: set status to DEACTIVATED (preserves historical data)
    await db.update(usersTable).set({ status: "DEACTIVATED" }).where(eq(usersTable.id, userId));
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

router.get(
  "/admin/users/:userId/subordinates",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    const subordinates = await db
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
        managerId: usersTable.managerId,
      })
      .from(usersTable)
      .where(eq(usersTable.managerId, userId))
      .orderBy(asc(usersTable.fullName));
    res.json(subordinates);
  },
);

const MANAGER_ELIGIBLE_ROLES = new Set(["MANAGER", "PRESIDENT", "SUPER_ADMIN"]);

router.patch(
  "/admin/users/:userId/manager",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    const { managerId } = req.body as { managerId?: unknown };
    const resolvedManagerId =
      managerId === null || managerId === undefined ? null : Number(managerId);
    if (resolvedManagerId !== null && (!Number.isInteger(resolvedManagerId) || resolvedManagerId <= 0)) {
      res.status(400).json({ error: "managerId must be a positive integer or null" });
      return;
    }
    // Validate that the target manager has an eligible role
    if (resolvedManagerId !== null) {
      const [managerRow] = await db
        .select({ id: usersTable.id, role: usersTable.role })
        .from(usersTable)
        .where(eq(usersTable.id, resolvedManagerId));
      if (!managerRow) {
        res.status(404).json({ error: "Manager user not found" });
        return;
      }
      if (!MANAGER_ELIGIBLE_ROLES.has(managerRow.role)) {
        res.status(400).json({ error: "managerId must refer to a user with role MANAGER, PRESIDENT, or SUPER_ADMIN" });
        return;
      }
    }
    const [updated] = await db
      .update(usersTable)
      .set({ managerId: resolvedManagerId })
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
        managerId: usersTable.managerId,
      });
    if (!updated) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json(updated);
  },
);

router.get("/users/list", requireAuth, async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: usersTable.id,
      fullName: usersTable.fullName,
      employeeCode: usersTable.employeeCode,
      role: usersTable.role,
      status: usersTable.status,
      gender: usersTable.gender,
      levelNumber: employeeLevelsTable.levelNumber,
      perDiemRate: employeeLevelsTable.perDiemRate,
      accommodationRate: employeeLevelsTable.accommodationRate,
    })
    .from(usersTable)
    .leftJoin(employeeLevelsTable, eq(usersTable.employeeLevelId, employeeLevelsTable.id))
    .where(and(eq(usersTable.status, "ACTIVE"), syntheticUserFilter))
    .orderBy(asc(usersTable.fullName));
  res.json(
    rows.map((u) => ({
      ...u,
      gender: (u.gender ?? "UNSPECIFIED") as "MALE" | "FEMALE" | "UNSPECIFIED",
      levelNumber: u.levelNumber ?? null,
      perDiemRate: u.perDiemRate ?? 0,
      accommodationRate: u.accommodationRate ?? 0,
    })),
  );
});

router.get("/users/search", requireAuth, async (req, res): Promise<void> => {
  const q = ((req.query.q as string) ?? "").trim();
  if (!q) { res.json([]); return; }
  const pattern = `%${q}%`;
  const results = await db
    .select({
      id: usersTable.id,
      fullName: usersTable.fullName,
      email: usersTable.email,
      department: usersTable.department,
      position: usersTable.position,
      avatarUrl: usersTable.avatarUrl,
    })
    .from(usersTable)
    .where(
      and(
        or(ilike(usersTable.fullName, pattern), ilike(usersTable.email, pattern)),
        eq(usersTable.status, "ACTIVE"),
      ),
    )
    .limit(10);
  res.json(
    results.map((u) => ({
      id: u.id,
      name: u.fullName,
      email: u.email ?? null,
      department: u.department ?? null,
      position: u.position ?? null,
      avatarUrl: u.avatarUrl ?? null,
    })),
  );
});

export default router;
