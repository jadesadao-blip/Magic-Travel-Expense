import { Router, type IRouter, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { Readable } from "stream";
import { db, usersTable } from "@workspace/db";
import {
  GetCurrentUserResponse,
  UpdateCurrentUserBody,
  UpdateCurrentUserResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { ObjectStorageService, ObjectNotFoundError, parseUploadOwnerId } from "../lib/objectStorage";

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

export default router;
