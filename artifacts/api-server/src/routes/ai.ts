import { Router, type IRouter, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { ScanReceiptBody, ParsePlanBody } from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { MSG_RECEIPT_READ_FAILED, MSG_TRIP_NOT_FOUND } from "../lib/messages";
import { msg } from "../lib/locale";
import { scanReceipt, parsePlan } from "../lib/ai";
import {
  ObjectStorageService,
  parseUploadOwnerId,
} from "../lib/objectStorage";
import { aiGlobalLimiter, aiScanLimiter, aiParseLimiter } from "../lib/rateLimiters";
import { db, aiJobsTable, budgetCategoriesTable, tripsTable } from "@workspace/db";

const router: IRouter = Router();
const objectStorage = new ObjectStorageService();

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

/**
 * The AI scan/parse routes read raw object contents by `objectPath`. These
 * objects are freshly uploaded and not yet linked to any expense/trip, so the
 * storage attachment ACL cannot apply. Instead we require that the path is an
 * owner-scoped upload (`/objects/uploads/<ownerId>/...`) belonging to the
 * caller, preventing any authenticated user from extracting another user's
 * private file through the AI response. Returns true if access is allowed.
 */
function authorizeUploadAccess(
  req: Request,
  res: Response,
  objectPath: string,
): boolean {
  const ownerId = parseUploadOwnerId(objectPath);
  if (ownerId === null || ownerId !== req.appUser!.id) {
    res.status(403).json({ error: "Forbidden" });
    return false;
  }
  return true;
}

/** Extract optional tripId from raw request body without requiring zod. */
function extractTripId(body: unknown): number | null {
  if (body === null || typeof body !== "object") return null;
  const raw = (body as Record<string, unknown>).tripId;
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
  return null;
}

/**
 * Validate file size (≤ 10MB) and content-type (jpeg/png/webp/pdf) from
 * trusted object storage metadata. Returns an error message string on
 * validation failure, or null if the file is acceptable.
 */
async function validateUploadMetadata(objectPath: string): Promise<string | null> {
  try {
    const file = await objectStorage.getObjectEntityFile(objectPath);
    const [metadata] = await file.getMetadata();
    const contentType = (metadata.contentType as string | undefined) ?? "";
    const size = metadata.size ? Number(metadata.size) : 0;

    const baseType = contentType.split(";")[0].trim().toLowerCase();
    if (!ALLOWED_CONTENT_TYPES.has(baseType)) {
      return `Unsupported file type '${baseType}'. Allowed: jpeg, png, webp, pdf`;
    }
    if (size > MAX_FILE_SIZE_BYTES) {
      return `File size ${size} bytes exceeds 10MB limit`;
    }
    return null;
  } catch {
    // If metadata fetch fails, let the downstream AI call produce a meaningful error
    return null;
  }
}

router.post(
  "/ai/scan-receipt",
  requireAuth,
  aiGlobalLimiter,
  aiScanLimiter,
  async (req, res): Promise<void> => {
    const parsed = ScanReceiptBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    if (!authorizeUploadAccess(req, res, parsed.data.objectPath)) return;

    // Validate file size and content-type from trusted storage metadata
    const validationError = await validateUploadMetadata(parsed.data.objectPath);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    try {
      const result = await scanReceipt(parsed.data.objectPath);
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, "Receipt scan failed");
      res.status(500).json({ error: msg(req, MSG_RECEIPT_READ_FAILED) });
    }
  },
);

router.post(
  "/ai/parse-plan",
  requireAuth,
  aiGlobalLimiter,
  aiParseLimiter,
  async (req, res): Promise<void> => {
    const parsed = ParsePlanBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    if (!authorizeUploadAccess(req, res, parsed.data.objectPath)) return;

    const userId = req.appUser!.id;
    const tripId = extractTripId(req.body);

    // Verify the caller owns the trip before queuing, if tripId provided
    if (tripId !== null) {
      const [trip] = await db
        .select({ ownerId: tripsTable.ownerId })
        .from(tripsTable)
        .where(eq(tripsTable.id, tripId));
      if (!trip) {
        res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
        return;
      }
      if (trip.ownerId !== userId) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
    }

    // Insert job record and return 202 immediately
    const [job] = await db
      .insert(aiJobsTable)
      .values({
        type: "parse-plan",
        tripId,
        requestedBy: userId,
        status: "PENDING",
        inputUrl: parsed.data.objectPath,
      })
      .returning();

    res.status(202).json({ jobId: job.id, status: "PENDING" });

    // Process Gemini in background — do not await
    const { objectPath, fileType } = parsed.data;
    const authorizedTripId = tripId; // already ownership-verified above
    setImmediate(() => {
      void (async () => {
        try {
          await db
            .update(aiJobsTable)
            .set({ status: "PROCESSING", startedAt: new Date() })
            .where(eq(aiJobsTable.id, job.id));

          const result = await parsePlan(objectPath, fileType);

          await db
            .update(aiJobsTable)
            .set({
              status: "COMPLETED",
              result: JSON.stringify(result),
              completedAt: new Date(),
            })
            .where(eq(aiJobsTable.id, job.id));

          // Auto-create budget categories if tripId provided and categories parsed.
          // Ownership already verified before job insertion — no re-check needed here.
          if (authorizedTripId !== null && result.categories.length > 0) {
            const [trip] = await db
              .select({ exchangeRates: tripsTable.exchangeRates })
              .from(tripsTable)
              .where(eq(tripsTable.id, authorizedTripId));

            const exchangeRates =
              (trip?.exchangeRates as { currency: string; rate: number }[] | null) ?? [];
            const baseCurrency = result.baseCurrency ?? "LAK";
            const rateSnapshot =
              baseCurrency === "LAK"
                ? 1
                : (exchangeRates.find((r) => r.currency === baseCurrency)?.rate ?? 1);

            await db.insert(budgetCategoriesTable).values(
              result.categories.map((cat) => ({
                tripId: authorizedTripId,
                categoryName: cat.categoryName,
                allocatedAmount: cat.allocatedAmount,
                currency: baseCurrency,
                rateSnapshot,
              })),
            );
          }
        } catch (error) {
          const errMsg = error instanceof Error ? error.message : String(error);
          try {
            await db
              .update(aiJobsTable)
              .set({ status: "FAILED", errorMsg: errMsg, completedAt: new Date() })
              .where(eq(aiJobsTable.id, job.id));
          } catch {
            // DB update failure — nothing more we can do in background
          }
        }
      })();
    });
  },
);

router.get("/ai/jobs/:jobId", requireAuth, async (req, res): Promise<void> => {
  const jobIdRaw = req.params["jobId"] as string;
  const jobId = parseInt(jobIdRaw, 10);
  if (!Number.isFinite(jobId)) {
    res.status(400).json({ error: "Invalid jobId" });
    return;
  }

  const [job] = await db
    .select()
    .from(aiJobsTable)
    .where(eq(aiJobsTable.id, jobId));

  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  if (job.requestedBy !== req.appUser!.id) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  res.json({
    jobId: job.id,
    type: job.type,
    tripId: job.tripId,
    status: job.status,
    result: job.result ? (JSON.parse(job.result) as unknown) : null,
    errorMsg: job.errorMsg,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
  });
});

export default router;
