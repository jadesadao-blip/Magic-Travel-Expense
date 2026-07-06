import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import { eq, inArray } from "drizzle-orm";
import {
  db,
  attachmentsTable,
  dailyExpensesTable,
  tripsTable,
} from "@workspace/db";
import {
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from "@workspace/api-zod";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { requireAuth, canSeeAllTrips, isSuperAdmin } from "../lib/auth";
import { getTripRole } from "../lib/tripPermissions";
import { cleanupOrphanedFiles } from "../jobs/cleanupOrphanedFiles";
import type { Logger } from "pino";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

/**
 * Resolve the owning trip for a stored object by walking
 * attachment.fileUrl -> expense -> trip. Returns the trip id and owner id, or
 * null if the object is not linked to any expense yet.
 */
async function getObjectTrip(
  objectPath: string,
): Promise<{ tripId: number; ownerId: number | null } | null> {
  const [attachment] = await db
    .select({ expenseId: attachmentsTable.expenseId })
    .from(attachmentsTable)
    .where(eq(attachmentsTable.fileUrl, objectPath));
  if (!attachment) return null;

  const [expense] = await db
    .select({ tripId: dailyExpensesTable.tripId })
    .from(dailyExpensesTable)
    .where(eq(dailyExpensesTable.id, attachment.expenseId));
  if (!expense) return null;

  const [trip] = await db
    .select({ id: tripsTable.id, ownerId: tripsTable.ownerId })
    .from(tripsTable)
    .where(eq(tripsTable.id, expense.tripId));
  if (!trip) return null;

  return { tripId: trip.id, ownerId: trip.ownerId ?? null };
}

/**
 * POST /storage/uploads/request-url
 *
 * Request a presigned URL for file upload.
 * The client sends JSON metadata (name, size, contentType) — NOT the file.
 * Then uploads the file directly to the returned presigned URL.
 */
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
]);

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_FILE_NAME_LENGTH = 255;

router.post("/storage/uploads/request-url", requireAuth, async (req: Request, res: Response) => {
  const parsed = RequestUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Missing or invalid required fields" });
    return;
  }

  const { name, size, contentType } = parsed.data;

  if (!ALLOWED_MIME_TYPES.has(contentType)) {
    res.status(400).json({
      error: "INVALID_CONTENT_TYPE",
      message: `File type '${contentType}' is not allowed. Accepted types: JPEG, PNG, WebP, HEIC, PDF.`,
    });
    return;
  }

  if (name.length > MAX_FILE_NAME_LENGTH) {
    res.status(400).json({
      error: "FILE_NAME_TOO_LONG",
      message: `File name must be ${MAX_FILE_NAME_LENGTH} characters or fewer.`,
    });
    return;
  }

  if (size > MAX_FILE_SIZE_BYTES) {
    res.status(400).json({
      error: "FILE_TOO_LARGE",
      message: `File size must not exceed 20 MB. Received: ${(size / 1024 / 1024).toFixed(1)} MB.`,
    });
    return;
  }

  try {

    const uploadURL = await objectStorageService.getObjectEntityUploadURL(
      req.appUser!.id,
    );
    const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);

    res.json(
      RequestUploadUrlResponse.parse({
        uploadURL,
        objectPath,
        metadata: { name, size, contentType },
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Error generating upload URL");
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

const DEFAULT_ORPHANED_UPLOAD_TTL_HOURS = 24;

/**
 * How old (in hours) an unlinked upload must be before the cleanup pass will
 * delete it. Configurable via ORPHANED_UPLOAD_TTL_HOURS; falls back to a 24h
 * default for any unset/invalid/non-positive value. The window is intentionally
 * far larger than the 15-minute signed-upload-URL lifetime so an in-progress
 * upload is never reclaimed mid-flow.
 */
export function getOrphanedUploadTtlHours(): number {
  const raw = process.env.ORPHANED_UPLOAD_TTL_HOURS;
  if (raw === undefined || raw === "") return DEFAULT_ORPHANED_UPLOAD_TTL_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_ORPHANED_UPLOAD_TTL_HOURS;
  }
  return parsed;
}

export interface PurgeOrphanedUploadsResult {
  scanned: number;
  aged: number;
  purged: number;
  ttlHours: number;
}

/**
 * Core purge logic shared by the HTTP endpoint and the scheduled job.
 *
 * 1. Lists every object under the uploads/ prefix.
 * 2. Keeps only those older than the configured TTL (recent uploads that may
 *    still be in-progress are left untouched).
 * 3. Cross-checks against attachmentsTable so a linked receipt is NEVER deleted.
 * 4. Deletes whatever remains (truly orphaned objects).
 *
 * Errors deleting individual objects are logged and skipped so the pass
 * continues reclaiming the rest.
 */
export async function purgeOrphanedUploads(
  log: Logger,
): Promise<PurgeOrphanedUploadsResult> {
  const ttlHours = getOrphanedUploadTtlHours();
  const cutoff = new Date(Date.now() - ttlHours * 60 * 60 * 1000);

  const objects = await objectStorageService.listUploadObjects();
  const aged = objects.filter((obj) => obj.createdAt <= cutoff);

  if (aged.length === 0) {
    return { scanned: objects.length, aged: 0, purged: 0, ttlHours };
  }

  // Cross-check the aged candidates against the attachments table; any path
  // still referenced by a saved expense is linked and must be preserved.
  const candidatePaths = aged.map((obj) => obj.objectPath);
  const linkedRows = await db
    .select({ fileUrl: attachmentsTable.fileUrl })
    .from(attachmentsTable)
    .where(inArray(attachmentsTable.fileUrl, candidatePaths));
  const linkedPaths = new Set(linkedRows.map((row) => row.fileUrl));

  const orphans = aged.filter((obj) => !linkedPaths.has(obj.objectPath));

  let purged = 0;
  for (const orphan of orphans) {
    try {
      await objectStorageService.deleteObjectEntity(orphan.objectPath);
      purged++;
    } catch (error) {
      // Don't abort the whole pass for one bad object (e.g. already gone);
      // log and keep reclaiming the rest.
      log.error(
        { err: error, objectPath: orphan.objectPath },
        "Failed to delete orphaned upload",
      );
    }
  }

  return { scanned: objects.length, aged: aged.length, purged, ttlHours };
}

/**
 * In-memory rate limit for the admin cleanup endpoint: one call per user per hour.
 * Map value is the Unix timestamp (ms) of the most recent allowed call.
 */
const adminCleanupLastCall = new Map<number, number>();

/**
 * Returns true and records the call if the user is within the allowed rate
 * (1/hr). Returns false without updating the map if they are rate-limited.
 */
function checkAdminCleanupRateLimit(userId: number): boolean {
  const last = adminCleanupLastCall.get(userId);
  const now = Date.now();
  if (last !== undefined && now - last < 60 * 60 * 1000) {
    return false;
  }
  adminCleanupLastCall.set(userId, now);
  return true;
}

/**
 * POST /admin/storage/cleanup-orphans
 *
 * SUPER_ADMIN–only, rate-limited to 1 call/hr per user.
 * Triggers the orphaned-file cleanup job and returns the scan summary.
 */
router.post(
  "/admin/storage/cleanup-orphans",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    if (!isSuperAdmin(req.appUser!)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    if (!checkAdminCleanupRateLimit(req.appUser!.id)) {
      res.status(429).json({ error: "Rate limit exceeded — try again in 1 hour" });
      return;
    }

    try {
      const result = await cleanupOrphanedFiles(req.log);
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, "Error running orphaned-file cleanup");
      res.status(500).json({ error: "Failed to run cleanup" });
    }
  },
);

/**
 * POST /storage/uploads/purge-orphans
 *
 * Admin-triggered cleanup pass that reclaims abandoned receipt uploads.
 *
 * When a client requests a presigned upload URL the object lands under its
 * owner-scoped path (/objects/uploads/{userId}/...), but it is only "claimed"
 * once POST /expenses/:expenseId/attachments links it via attachmentsTable.
 * fileUrl. If the user abandons the flow the object lingers forever.
 *
 * Restricted to privileged roles (MANAGER / FINANCE) via canSeeAllTrips.
 */
router.post(
  "/storage/uploads/purge-orphans",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    if (!canSeeAllTrips(req.appUser!)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    try {
      const result = await purgeOrphanedUploads(req.log);
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, "Error purging orphaned uploads");
      res.status(500).json({ error: "Failed to purge orphaned uploads" });
    }
  },
);

/**
 * GET /storage/public-objects/*
 *
 * Serve public assets from PUBLIC_OBJECT_SEARCH_PATHS.
 * These are unconditionally public — no authentication or ACL checks.
 * IMPORTANT: Always provide this endpoint when object storage is set up.
 */
router.get("/storage/public-objects/*filePath", async (req: Request, res: Response) => {
  try {
    const raw = req.params.filePath;
    const filePath = Array.isArray(raw) ? raw.join("/") : raw;
    const file = await objectStorageService.searchPublicObject(filePath);
    if (!file) {
      res.status(404).json({ error: "File not found" });
      return;
    }

    const response = await objectStorageService.downloadObject(file);

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.on("error", (streamErr) => {
        req.log.error({ err: streamErr }, "Stream error serving public object");
        if (!res.headersSent) res.status(500).json({ error: "Stream error" });
        else res.destroy(streamErr);
      });
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    req.log.error({ err: error }, "Error serving public object");
    res.status(500).json({ error: "Failed to serve public object" });
  }
});

/**
 * GET /storage/objects/*
 *
 * Serve object entities from PRIVATE_OBJECT_DIR.
 * These are served from a separate path from /public-objects and can optionally
 * be protected with authentication or ACL checks based on the use case.
 */
router.get("/storage/objects/*path", requireAuth, async (req: Request, res: Response) => {
  try {
    const raw = req.params.path;
    const wildcardPath = Array.isArray(raw) ? raw.join("/") : raw;
    const objectPath = `/objects/${wildcardPath}`;

    // Authorize before touching storage so non-owners cannot enumerate which
    // objects exist. Receipts are private: the requester may view an object only
    // if they have an all-trips visibility role, own the trip it belongs to, or
    // are a collaborator on that trip (shared plans grant access via
    // trip_collaborators, e.g. external users who never "own" the trip).
    const user = req.appUser!;
    if (!canSeeAllTrips(user)) {
      const objectTrip = await getObjectTrip(objectPath);
      if (objectTrip === null) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      const isOwner = objectTrip.ownerId === user.id;
      if (!isOwner) {
        const role = await getTripRole(objectTrip.tripId, user.id);
        if (role === null) {
          res.status(403).json({ error: "Forbidden" });
          return;
        }
      }
    }

    const objectFile = await objectStorageService.getObjectEntityFile(objectPath);
    const response = await objectStorageService.downloadObject(objectFile);

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.on("error", (streamErr) => {
        req.log.error({ err: streamErr }, "Stream error serving object");
        if (!res.headersSent) res.status(500).json({ error: "Stream error" });
        else res.destroy(streamErr);
      });
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      req.log.warn({ err: error }, "Object not found");
      res.status(404).json({ error: "Object not found" });
      return;
    }
    req.log.error({ err: error }, "Error serving object");
    res.status(500).json({ error: "Failed to serve object" });
  }
});

export default router;
