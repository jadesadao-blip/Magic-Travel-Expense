import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq } from "drizzle-orm";
import {
  db,
  tripsTable,
  dailyExpensesTable,
  attachmentsTable,
} from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { parseUploadOwnerId, ObjectStorageService } from "../lib/objectStorage";

const objectStorageService = new ObjectStorageService();

const router: IRouter = Router();

/**
 * Resolve ownership for an expense: return the trip's ownerId, or null if
 * the expense (or its parent trip) does not exist.
 */
async function getExpenseOwnerId(
  expenseId: number,
): Promise<number | null> {
  const [expense] = await db
    .select({ tripId: dailyExpensesTable.tripId })
    .from(dailyExpensesTable)
    .where(eq(dailyExpensesTable.id, expenseId));
  if (!expense) return null;

  const [trip] = await db
    .select({ ownerId: tripsTable.ownerId })
    .from(tripsTable)
    .where(eq(tripsTable.id, expense.tripId));
  if (!trip) return null;

  return trip.ownerId;
}

/**
 * POST /expenses/:expenseId/attachments
 *
 * Add a single attachment to an existing expense.
 * Only the expense's trip owner may attach files.
 */
router.post(
  "/expenses/:expenseId/attachments",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const expenseId = Number(req.params.expenseId);
    if (!Number.isInteger(expenseId) || expenseId <= 0) {
      res.status(400).json({ error: "Invalid expenseId" });
      return;
    }

    const { fileUrl, fileType } = req.body ?? {};
    if (!fileUrl || !fileType) {
      res.status(400).json({ error: "fileUrl and fileType are required" });
      return;
    }

    const tripOwnerId = await getExpenseOwnerId(expenseId);
    if (tripOwnerId === null) {
      res.status(404).json({ error: "Expense not found" });
      return;
    }

    if (tripOwnerId !== req.appUser!.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    // Reject objects that aren't scoped to this user's upload path
    // (/objects/uploads/{userId}/...). This stops a user from linking another
    // user's freshly-uploaded — but not-yet-attached — object to their own
    // expense, which would otherwise grant them read access to it via the
    // owner-chain check in GET /storage/objects/*.
    if (parseUploadOwnerId(fileUrl) !== req.appUser!.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const [attachment] = await db
      .insert(attachmentsTable)
      .values({ expenseId, fileUrl, fileType })
      .returning();

    res.status(201).json(attachment);
  },
);

/**
 * DELETE /expenses/:expenseId/attachments/:attachmentId
 *
 * Remove a specific attachment from an expense.
 * Only the expense's trip owner may delete attachments.
 * The attachment must belong to the specified expense — mismatched IDs return 404.
 */
router.delete(
  "/expenses/:expenseId/attachments/:attachmentId",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const expenseId = Number(req.params.expenseId);
    const attachmentId = Number(req.params.attachmentId);

    if (!Number.isInteger(expenseId) || expenseId <= 0) {
      res.status(400).json({ error: "Invalid expenseId" });
      return;
    }
    if (!Number.isInteger(attachmentId) || attachmentId <= 0) {
      res.status(400).json({ error: "Invalid attachmentId" });
      return;
    }

    const tripOwnerId = await getExpenseOwnerId(expenseId);
    if (tripOwnerId === null) {
      res.status(404).json({ error: "Expense not found" });
      return;
    }

    if (tripOwnerId !== req.appUser!.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    // Scope the lookup to BOTH attachmentId AND expenseId — prevents one user
    // from deleting another expense's attachments by guessing attachment IDs.
    const [existing] = await db
      .select({ id: attachmentsTable.id, fileUrl: attachmentsTable.fileUrl })
      .from(attachmentsTable)
      .where(
        and(
          eq(attachmentsTable.id, attachmentId),
          eq(attachmentsTable.expenseId, expenseId),
        ),
      );

    if (!existing) {
      res.status(404).json({ error: "Attachment not found" });
      return;
    }

    // Best-effort GCS deletion — log failures but never block the DB delete.
    try {
      await objectStorageService.deleteObjectEntity(existing.fileUrl);
    } catch (error) {
      req.log.error(
        { level: "error", event: "GCS_DELETE_FAILED", fileUrl: existing.fileUrl, expenseId, error },
        "Failed to delete GCS object for attachment; proceeding with DB delete",
      );
    }

    await db
      .delete(attachmentsTable)
      .where(
        and(
          eq(attachmentsTable.id, attachmentId),
          eq(attachmentsTable.expenseId, expenseId),
        ),
      );

    res.sendStatus(204);
  },
);

export default router;
