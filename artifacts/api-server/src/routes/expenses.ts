import { Router, type IRouter, type Request } from "express";
import { and, eq, asc, sql, ne, isNull, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  attachmentsTable,
  type Trip,
} from "@workspace/db";
import { getTripRole, canEditExpenses } from "../lib/tripPermissions";
import {
  ListExpensesParams,
  ListExpensesResponse,
  CreateExpenseBody,
  CreateExpenseParams,
  UpdateExpenseBody,
  UpdateExpenseParams,
  UpdateExpenseResponse,
  DeleteExpenseParams,
} from "@workspace/api-zod";
import { requireAuth, canSeeAllTrips, isSuperAdmin, canManageAllTrips } from "../lib/auth";
import {
  MSG_TRIP_NOT_FOUND,
  MSG_EXPENSE_NOT_FOUND,
  MSG_EXPENSE_ALREADY_SAVED,
  MSG_EXPENSE_LOCKED_ADD,
  MSG_EXPENSE_LOCKED_EDIT,
  MSG_EXPENSE_LOCKED_DELETE,
  MSG_EXPENSE_EDIT_OWN_ONLY,
  MSG_EXPENSE_DELETE_OWN_ONLY,
  MSG_CONCURRENT_REQUEST,
  MSG_INVALID_CATEGORY_ID,
  MSG_PER_DIEM_AUTO_MANAGED,
  MSG_PER_DIEM_AUTO_DELETE_FORBIDDEN,
} from "../lib/messages";
import { msg } from "../lib/locale";
import { toDateOnly } from "../lib/dates";
import {
  serializeExpense,
  participantNamesByUserId,
  attachmentsByExpenses,
  spentByCategories,
  type AttachmentRow,
} from "../lib/tripData";
import { computeBudgetWarning } from "@workspace/budget";
import { validateExpenseDate } from "../lib/dateValidation";
import { rejectPlaceholderForeignRate } from "../lib/foreignRate";
import { calculateSplit, InvalidCustomSplitError, type SplitDetail } from "../lib/roomSplit";
import {
  ObjectNotFoundError,
  ObjectStorageService,
} from "../lib/objectStorage";
import type { Response } from "express";

/**
 * Guard that rejects the request with 400 when amountPaid or exchangeRate are
 * non-finite / out-of-range, or when the derived amountLak overflows to
 * Infinity.  Returns true when a 400 was already sent.
 */
function rejectNonFiniteAmounts(
  res: Response,
  amountPaid: number,
  exchangeRate: number,
  amountLak: number,
): boolean {
  if (
    !Number.isFinite(amountPaid) ||
    amountPaid < 0 ||
    !Number.isFinite(exchangeRate) ||
    exchangeRate <= 0 ||
    !Number.isFinite(amountLak)
  ) {
    res.status(400).json({ error: "Invalid expense amount" });
    return true;
  }
  return false;
}

const router: IRouter = Router();

const objectStorage = new ObjectStorageService();

type AttachmentInput = { fileType: string; fileUrl: string };

/**
 * Keep only attachments that actually have a backing object in storage. A
 * client can send `/objects/uploads/<id>/<uuid>` for a receipt that was never
 * uploaded (or whose upload expired), which would otherwise persist a dangling
 * attachment that 404s in the detail/receipt viewer. We confirm existence here
 * — mirroring the external expense routes — so broken links are dropped before
 * they ever reach the database. Unlike the external routes we do not also
 * enforce the owner path segment: employee expenses are collaborative, so an
 * OWNER/MANAGER editing an expense may legitimately keep receipts uploaded by
 * the original recorder.
 */
async function keepBackedAttachments(
  attachments: AttachmentInput[],
): Promise<AttachmentInput[]> {
  const backed: AttachmentInput[] = [];
  for (const a of attachments) {
    try {
      await objectStorage.getObjectEntityFile(a.fileUrl);
      backed.push(a);
    } catch (err) {
      if (err instanceof ObjectNotFoundError) continue;
      throw err;
    }
  }
  return backed;
}

/**
 * Permanently delete the storage objects backing the given receipt paths, but
 * only for paths no longer referenced by any attachment row. Swapping or
 * clearing a receipt on an employee expense otherwise leaves the previous
 * upload behind until the nightly orphan sweep runs; freeing it here keeps
 * storage tidy immediately. Mirrors the external routes' freeDetachedReceipts.
 * Failures (including an already-missing object) are logged and swallowed so a
 * storage hiccup never fails the user's edit.
 */
async function freeDetachedReceipts(
  req: Request,
  detachedUrls: string[],
): Promise<void> {
  if (detachedUrls.length === 0) return;

  const stillReferenced = await db
    .select({ fileUrl: attachmentsTable.fileUrl })
    .from(attachmentsTable)
    .where(inArray(attachmentsTable.fileUrl, detachedUrls));
  const referenced = new Set(stillReferenced.map((r) => r.fileUrl));

  for (const url of detachedUrls) {
    if (referenced.has(url)) continue;
    try {
      await objectStorage.deleteObjectEntity(url);
    } catch (err) {
      if (err instanceof ObjectNotFoundError) continue;
      req.log?.warn(
        { event: "RECEIPT_DELETE_FAILED", objectPath: url, err },
        "Failed to free detached receipt object",
      );
    }
  }
}

const LOCKED_STATUSES = ["SUBMITTED", "APPROVED", "CLEARED"];

export const activeTripLocks = new Set<number>();

async function loadTrip(tripId: number): Promise<Trip | null> {
  const [trip] = await db
    .select()
    .from(tripsTable)
    .where(and(eq(tripsTable.id, tripId), isNull(tripsTable.deletedAt)));
  return trip ?? null;
}

async function categoryName(
  categoryId: number | null,
): Promise<string | null> {
  if (categoryId == null) return null;
  const [c] = await db
    .select({ name: budgetCategoriesTable.categoryName })
    .from(budgetCategoriesTable)
    .where(eq(budgetCategoriesTable.id, categoryId));
  return c?.name ?? null;
}

/**
 * Fix 2 — Cross-Trip CategoryId Injection Guard.
 * Verifies the category exists AND belongs to the given trip.
 * Returns true if valid (or categoryId is null/undefined).
 */
async function validateCategoryOwnership(
  categoryId: number | null | undefined,
  tripId: number,
): Promise<boolean> {
  if (categoryId == null) return true;
  const [cat] = await db
    .select({ tripId: budgetCategoriesTable.tripId })
    .from(budgetCategoriesTable)
    .where(
      and(
        eq(budgetCategoriesTable.id, categoryId),
        eq(budgetCategoriesTable.tripId, tripId),
      ),
    );
  return cat != null;
}

router.get(
  "/trips/:tripId/expenses",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ListExpensesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const trip = await loadTrip(params.data.tripId);
    if (!trip) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    const user = req.appUser!;
    const accessRole = await getTripRole(trip.id, user.id);
    if (accessRole === null && !canSeeAllTrips(user)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const recorderTable = alias(usersTable, "recorder");
    const rows = await db
      .select({
        expense: dailyExpensesTable,
        categoryName: budgetCategoriesTable.categoryName,
        recorderUserId: recorderTable.id,
        recorderName: recorderTable.fullName,
        recorderAvatarUrl: recorderTable.avatarUrl,
      })
      .from(dailyExpensesTable)
      .leftJoin(
        budgetCategoriesTable,
        eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id),
      )
      .leftJoin(
        recorderTable,
        eq(dailyExpensesTable.recordedByUserId, recorderTable.id),
      )
      .where(and(eq(dailyExpensesTable.tripId, trip.id), isNull(dailyExpensesTable.deletedAt)))
      .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id));

    const attMap = await attachmentsByExpenses(rows.map((r) => r.expense.id));
    const nameById = participantNamesByUserId(trip.participants);

    const userId = user.id;
    res.json(
      ListExpensesResponse.parse(
        rows.map(({ expense, categoryName: cName, recorderUserId, recorderName, recorderAvatarUrl }) => {
          const serialized = serializeExpense(
            expense,
            trip.startDate,
            trip.endDate,
            cName ?? null,
            attMap.get(expense.id) ?? [],
            nameById,
          );
          const details = serialized.splitDetails as SplitDetail[] | null;
          const myEntry = details?.find((d) => d.userId != null && d.userId === userId) ?? null;
          return {
            ...serialized,
            myAllocatedAmountLak: myEntry?.allocatedAmountLak ?? null,
            recordedByUser: recorderUserId
              ? { userId: recorderUserId, name: recorderName ?? null, avatarUrl: recorderAvatarUrl ?? null }
              : null,
          };
        }),
      ),
    );
  },
);

router.post(
  "/trips/:tripId/expenses",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = CreateExpenseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const parsed = CreateExpenseBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const data = parsed.data;
    const trip = await loadTrip(params.data.tripId);
    if (!trip) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    const createUser = req.appUser!;
    const createRole = await getTripRole(trip.id, createUser.id);
    if (!canEditExpenses(createRole) && !canManageAllTrips(createUser)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    // Fix 4 — Status Mutation Lock (bypassed for SUPER_ADMIN)
    if (LOCKED_STATUSES.includes(trip.status) && !isSuperAdmin(req.appUser!)) {
      res.status(403).json({
        error: `${msg(req, MSG_EXPENSE_LOCKED_ADD)} ${trip.status}`,
      });
      return;
    }

    if (activeTripLocks.has(trip.id)) {
      res.status(409).json({ code: "CONCURRENT_LOCK", error: msg(req, MSG_CONCURRENT_REQUEST) });
      return;
    }
    activeTripLocks.add(trip.id);
    try {

    // Fix 2 — Cross-Trip CategoryId Injection Guard
    if (!(await validateCategoryOwnership(data.categoryId, trip.id))) {
      res.status(400).json({ error: msg(req, MSG_INVALID_CATEGORY_ID) });
      return;
    }

    // Block manual per-diem entry: per-diem (ອັດຕາກິນ) is auto-generated from the
    // budget plan whenever the trip has per-diem enabled. Reject any manual add to
    // the per-diem category so it cannot collide with auto-generated rows.
    if (data.categoryId != null && trip.perDiemEnabled) {
      const [cat] = await db
        .select({ categoryName: budgetCategoriesTable.categoryName })
        .from(budgetCategoriesTable)
        .where(eq(budgetCategoriesTable.id, data.categoryId))
        .limit(1);
      const isPerDiemCategory =
        cat != null && cat.categoryName.toLowerCase().includes("ອັດຕາກິນ");
      if (isPerDiemCategory) {
        res.status(409).json({
          error: msg(req, MSG_PER_DIEM_AUTO_MANAGED),
        });
        return;
      }
    }

    const expenseDateStr = toDateOnly(data.expenseDate);
    const dateValidation = validateExpenseDate(expenseDateStr, trip.startDate, trip.endDate);
    if (!dateValidation.valid) {
      res.status(400).json({ error: dateValidation.error });
      return;
    }

    if (rejectPlaceholderForeignRate(res, data.currency, data.exchangeRate)) {
      return;
    }

    const amountLak = data.amountPaid * data.exchangeRate;

    if (rejectNonFiniteAmounts(res, data.amountPaid, data.exchangeRate, amountLak)) {
      return;
    }

    const postSplitMethod = data.splitMethod ?? "PROPORTIONAL";
    const postTripParticipants = (trip.participants as { userId: number | null; userName: string; role: string; accommodationRate: number }[] | null) ?? [];
    let postSplitDetails: SplitDetail[] | null = null;
    if (data.roomOccupants && data.roomOccupants.length > 0) {
      try {
        postSplitDetails = calculateSplit(amountLak, data.roomOccupants, postSplitMethod, postTripParticipants, (data.splitDetails as SplitDetail[] | undefined) ?? null);
      } catch (err) {
        if (err instanceof InvalidCustomSplitError) {
          res.status(422).json({ error: "INVALID_CUSTOM_SPLIT", detail: err.message });
          return;
        }
        throw err;
      }
    }

    if (data.isNoBill && trip.noBillLimitLak != null) {
      const [agg] = await db
        .select({ total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)` })
        .from(dailyExpensesTable)
        .where(and(eq(dailyExpensesTable.tripId, trip.id), eq(dailyExpensesTable.isNoBill, true), isNull(dailyExpensesTable.deletedAt)));
      const currentTotalLak = Number(agg?.total ?? 0);
      if (currentTotalLak + amountLak > trip.noBillLimitLak) {
        res.status(422).json({
          error: "NO_BILL_LIMIT_EXCEEDED",
          currentTotalLak,
          limitLak: trip.noBillLimitLak,
          thisExpenseLak: amountLak,
        });
        return;
      }
    }

    let expense: typeof dailyExpensesTable.$inferSelect;
    try {
      [expense] = await db
        .insert(dailyExpensesTable)
        .values({
          tripId: trip.id,
          categoryId: data.categoryId ?? null,
          advanceCashSubCategoryId: data.advanceCashSubCategoryId ?? null,
          expenseDate: toDateOnly(data.expenseDate),
          description: data.description,
          amountPaid: data.amountPaid,
          currency: data.currency,
          exchangeRate: data.exchangeRate,
          amountLak,
          budgetAmount: data.budgetAmount ?? null,
          isNoBill: data.isNoBill ?? false,
          remark: data.remark ?? null,
          roomType: data.roomType ?? null,
          roomOccupants: data.roomOccupants ? (data.roomOccupants as unknown as typeof dailyExpensesTable.$inferInsert["roomOccupants"]) : null,
          splitMethod: postSplitDetails ? postSplitMethod : null,
          splitDetails: postSplitDetails as unknown as typeof dailyExpensesTable.$inferInsert["splitDetails"],
          recordedBy: createUser.fullName,
          recordedByUserId: createUser.id,
        })
        .returning();
    } catch (err) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23505") {
        res.status(409).json({ error: msg(req, MSG_EXPENSE_ALREADY_SAVED) });
        return;
      }
      throw err;
    }

    let attachments: AttachmentRow[] = [];
    if (data.attachments && data.attachments.length > 0) {
      const safe = await keepBackedAttachments(data.attachments);
      if (safe.length > 0) {
        const inserted = await db
          .insert(attachmentsTable)
          .values(
            safe.map((a) => ({
              expenseId: expense.id,
              fileType: a.fileType,
              fileUrl: a.fileUrl,
            })),
          )
          .returning();
        attachments = inserted.map((a) => ({
          id: a.id,
          expenseId: a.expenseId,
          fileType: a.fileType,
          fileUrl: a.fileUrl,
        }));
      }
    }

    const cName = await categoryName(expense.categoryId);
    const serialized = serializeExpense(expense, trip.startDate, trip.endDate, cName, attachments);

    type ResponseBody = typeof serialized & {
      warning?: { code: string };
      budgetWarning?: import("@workspace/budget").BudgetWarning;
    };
    const responseBody: ResponseBody = serialized;

    if (dateValidation.outsideRange) {
      responseBody.warning = { code: "DATE_OUTSIDE_TRIP_RANGE" };
    }

    if (expense.categoryId != null && cName) {
      const catSpentMap = await spentByCategories(trip.id);
      const sameName = await db
        .select({
          id: budgetCategoriesTable.id,
          subItem: budgetCategoriesTable.subItem,
          allocatedAmount: budgetCategoriesTable.allocatedAmount,
          rateSnapshot: budgetCategoriesTable.rateSnapshot,
        })
        .from(budgetCategoriesTable)
        .where(
          and(
            eq(budgetCategoriesTable.tripId, trip.id),
            eq(budgetCategoriesTable.categoryName, cName),
          ),
        );
      if (sameName.length > 0) {
        const rowInputs = sameName.map((r) => ({
          subItem: r.subItem ?? null,
          allocatedLak: Number(r.allocatedAmount) * (r.rateSnapshot ?? 1),
          actualLak: catSpentMap.get(r.id) ?? 0,
        }));
        const allocatedLak = rowInputs.reduce((sum, r) => sum + r.allocatedLak, 0);
        const actualLak = rowInputs.reduce((sum, r) => sum + r.actualLak, 0);
        const warning = computeBudgetWarning({ categoryName: cName, allocatedLak, actualLak }, rowInputs);
        if (warning) responseBody.budgetWarning = warning;
      }
    }

    res.status(201).json(responseBody);
    } finally {
      activeTripLocks.delete(trip.id);
    }
  },
);

router.patch(
  "/expenses/:expenseId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = UpdateExpenseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const parsed = UpdateExpenseBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const data = parsed.data;

    const [existing] = await db
      .select()
      .from(dailyExpensesTable)
      .where(and(eq(dailyExpensesTable.id, params.data.expenseId), isNull(dailyExpensesTable.deletedAt)));
    if (!existing) {
      res.status(404).json({ error: msg(req, MSG_EXPENSE_NOT_FOUND) });
      return;
    }
    const trip = await loadTrip(existing.tripId);
    if (!trip) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const patchUser = req.appUser!;
    const patchRole = await getTripRole(trip.id, patchUser.id);
    const patchIsRecorder = existing.recordedByUserId === patchUser.id || existing.recordedByUserId === null;
    if (!canEditExpenses(patchRole) && !canManageAllTrips(patchUser)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (canEditExpenses(patchRole) && patchRole !== "OWNER" && !patchIsRecorder && !canManageAllTrips(patchUser)) {
      res.status(403).json({ error: msg(req, MSG_EXPENSE_EDIT_OWN_ONLY) });
      return;
    }

    // Fix 4 — Status Mutation Lock (bypassed for SUPER_ADMIN)
    if (LOCKED_STATUSES.includes(trip.status) && !isSuperAdmin(req.appUser!)) {
      res.status(403).json({
        error: `${msg(req, MSG_EXPENSE_LOCKED_EDIT)} ${trip.status}`,
      });
      return;
    }

    if (activeTripLocks.has(trip.id)) {
      res.status(409).json({ code: "CONCURRENT_LOCK", error: msg(req, MSG_CONCURRENT_REQUEST) });
      return;
    }
    activeTripLocks.add(trip.id);
    try {

    // Fix 2 — Cross-Trip CategoryId Injection Guard (only when categoryId is being changed)
    if (data.categoryId !== undefined) {
      if (!(await validateCategoryOwnership(data.categoryId, trip.id))) {
        res.status(400).json({ error: msg(req, MSG_INVALID_CATEGORY_ID) });
        return;
      }
      // Block converting an expense into the auto-managed per-diem category.
      if (data.categoryId != null && trip.perDiemEnabled) {
        const [cat] = await db
          .select({ categoryName: budgetCategoriesTable.categoryName })
          .from(budgetCategoriesTable)
          .where(eq(budgetCategoriesTable.id, data.categoryId))
          .limit(1);
        if (cat != null && cat.categoryName.toLowerCase().includes("ອັດຕາກິນ")) {
          res.status(409).json({
            error: msg(req, MSG_PER_DIEM_AUTO_MANAGED),
          });
          return;
        }
      }
    }

    let patchDateValidation: { valid: true; outsideRange: boolean } | null = null;
    if (data.expenseDate !== undefined) {
      const patchDateStr = toDateOnly(data.expenseDate);
      const result = validateExpenseDate(patchDateStr, trip.startDate, trip.endDate);
      if (!result.valid) {
        res.status(400).json({ error: result.error });
        return;
      }
      patchDateValidation = result;
    }

    const nextIsNoBill = data.isNoBill ?? existing.isNoBill;
    const nextRemark =
      data.remark !== undefined ? data.remark : existing.remark;

    const amountPaid = data.amountPaid ?? existing.amountPaid;
    const exchangeRate = data.exchangeRate ?? existing.exchangeRate;
    const nextCurrency = data.currency ?? existing.currency;
    const amountLak = amountPaid * exchangeRate;

    if (rejectPlaceholderForeignRate(res, nextCurrency, exchangeRate)) {
      return;
    }

    if (rejectNonFiniteAmounts(res, amountPaid, exchangeRate, amountLak)) {
      return;
    }

    const patchNextRoomOccupants = data.roomOccupants !== undefined
      ? (data.roomOccupants ?? null)
      : (existing.roomOccupants as { userId: number | null; userName: string }[] | null);
    const patchNextSplitMethod = data.splitMethod ?? existing.splitMethod ?? "PROPORTIONAL";
    const patchShouldRecalculate = data.roomOccupants !== undefined || data.splitMethod !== undefined || data.amountPaid !== undefined || data.exchangeRate !== undefined;
    let patchSplitDetails: SplitDetail[] | null = existing.splitDetails as SplitDetail[] | null;
    if (patchShouldRecalculate) {
      if (patchNextRoomOccupants && patchNextRoomOccupants.length > 0) {
        const patchTripParticipants = (trip.participants as { userId: number | null; userName: string; role: string; accommodationRate: number }[] | null) ?? [];
        try {
          patchSplitDetails = calculateSplit(amountLak, patchNextRoomOccupants, patchNextSplitMethod, patchTripParticipants, (data.splitDetails as SplitDetail[] | undefined) ?? null);
        } catch (err) {
          if (err instanceof InvalidCustomSplitError) {
            res.status(422).json({ error: "INVALID_CUSTOM_SPLIT", detail: err.message });
            return;
          }
          throw err;
        }
      } else {
        patchSplitDetails = null;
      }
    }

    if (nextIsNoBill && trip.noBillLimitLak != null) {
      const [agg] = await db
        .select({ total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)` })
        .from(dailyExpensesTable)
        .where(and(
          eq(dailyExpensesTable.tripId, trip.id),
          eq(dailyExpensesTable.isNoBill, true),
          ne(dailyExpensesTable.id, existing.id),
          isNull(dailyExpensesTable.deletedAt),
        ));
      const currentTotalLak = Number(agg?.total ?? 0);
      if (currentTotalLak + amountLak > trip.noBillLimitLak) {
        res.status(422).json({
          error: "NO_BILL_LIMIT_EXCEEDED",
          currentTotalLak,
          limitLak: trip.noBillLimitLak,
          thisExpenseLak: amountLak,
        });
        return;
      }
    }

    const [updated] = await db
      .update(dailyExpensesTable)
      .set({
        categoryId:
          data.categoryId !== undefined ? data.categoryId : existing.categoryId,
        advanceCashSubCategoryId:
          data.advanceCashSubCategoryId !== undefined
            ? data.advanceCashSubCategoryId
            : existing.advanceCashSubCategoryId,
        expenseDate:
          data.expenseDate !== undefined
            ? toDateOnly(data.expenseDate)
            : existing.expenseDate,
        description: data.description ?? existing.description,
        amountPaid,
        currency: data.currency ?? existing.currency,
        exchangeRate,
        amountLak,
        budgetAmount: data.budgetAmount !== undefined ? data.budgetAmount : existing.budgetAmount,
        isNoBill: nextIsNoBill,
        remark: nextRemark ?? null,
        roomType: data.roomType !== undefined ? (data.roomType ?? null) : existing.roomType,
        roomOccupants: data.roomOccupants !== undefined
          ? (data.roomOccupants as unknown as typeof dailyExpensesTable.$inferInsert["roomOccupants"] ?? null)
          : existing.roomOccupants,
        splitMethod: patchSplitDetails ? patchNextSplitMethod : (patchShouldRecalculate ? null : existing.splitMethod),
        splitDetails: patchSplitDetails as unknown as typeof dailyExpensesTable.$inferInsert["splitDetails"],
      })
      .where(eq(dailyExpensesTable.id, params.data.expenseId))
      .returning();

    if (data.attachments) {
      const oldAttachments = await db
        .select({ fileUrl: attachmentsTable.fileUrl })
        .from(attachmentsTable)
        .where(eq(attachmentsTable.expenseId, updated.id));

      await db
        .delete(attachmentsTable)
        .where(eq(attachmentsTable.expenseId, updated.id));
      const safe = await keepBackedAttachments(data.attachments);
      if (safe.length > 0) {
        await db.insert(attachmentsTable).values(
          safe.map((a) => ({
            expenseId: updated.id,
            fileType: a.fileType,
            fileUrl: a.fileUrl,
          })),
        );
      }

      // Receipts present before the edit but absent from the new set are now
      // detached; free their storage objects so clears/replaces don't leak.
      const keptUrls = new Set(safe.map((a) => a.fileUrl));
      const detachedUrls = oldAttachments
        .map((a) => a.fileUrl)
        .filter((url) => !keptUrls.has(url));
      await freeDetachedReceipts(req, detachedUrls);
    }

    const attMap = await attachmentsByExpenses([updated.id]);
    const cName = await categoryName(updated.categoryId);
    const patchSerialized = serializeExpense(
      updated,
      trip.startDate,
      trip.endDate,
      cName,
      attMap.get(updated.id) ?? [],
    );
    const patchUserId = req.appUser!.id;
    const patchDetails = patchSerialized.splitDetails as SplitDetail[] | null;
    const patchMyEntry = patchDetails?.find((d) => d.userId != null && d.userId === patchUserId) ?? null;
    const patchParsed = UpdateExpenseResponse.parse({ ...patchSerialized, myAllocatedAmountLak: patchMyEntry?.allocatedAmountLak ?? null });

    type PatchResponseBody = typeof patchParsed & {
      warning?: { code: string };
      budgetWarning?: import("@workspace/budget").BudgetWarning;
    };
    const patchResponseBody: PatchResponseBody = { ...patchParsed };

    if (updated.categoryId != null && cName) {
      const catSpentMap = await spentByCategories(trip.id);
      const sameName = await db
        .select({
          id: budgetCategoriesTable.id,
          subItem: budgetCategoriesTable.subItem,
          allocatedAmount: budgetCategoriesTable.allocatedAmount,
          rateSnapshot: budgetCategoriesTable.rateSnapshot,
        })
        .from(budgetCategoriesTable)
        .where(
          and(
            eq(budgetCategoriesTable.tripId, trip.id),
            eq(budgetCategoriesTable.categoryName, cName),
          ),
        );
      if (sameName.length > 0) {
        const rowInputs = sameName.map((r) => ({
          subItem: r.subItem ?? null,
          allocatedLak: Number(r.allocatedAmount) * (r.rateSnapshot ?? 1),
          actualLak: catSpentMap.get(r.id) ?? 0,
        }));
        const allocatedLak = rowInputs.reduce((sum, r) => sum + r.allocatedLak, 0);
        const actualLak = rowInputs.reduce((sum, r) => sum + r.actualLak, 0);
        const warning = computeBudgetWarning({ categoryName: cName, allocatedLak, actualLak }, rowInputs);
        if (warning) patchResponseBody.budgetWarning = warning;
      }
    }

    if (patchDateValidation?.outsideRange) {
      res.json({ ...patchResponseBody, warning: { code: "DATE_OUTSIDE_TRIP_RANGE" } });
    } else {
      res.json(patchResponseBody);
    }
    } finally {
      activeTripLocks.delete(trip.id);
    }
  },
);

router.delete(
  "/expenses/:expenseId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = DeleteExpenseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [existing] = await db
      .select()
      .from(dailyExpensesTable)
      .where(and(eq(dailyExpensesTable.id, params.data.expenseId), isNull(dailyExpensesTable.deletedAt)));
    if (!existing) {
      res.status(404).json({ error: msg(req, MSG_EXPENSE_NOT_FOUND) });
      return;
    }
    const trip = await loadTrip(existing.tripId);
    if (!trip) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const user = req.appUser!;
    const deleteRole = await getTripRole(trip.id, user.id);
    // Auto-generated per-diem rows are locked: only Finance/Admin may delete them.
    if (existing.isAutoGenerated && !canManageAllTrips(user)) {
      res.status(403).json({
        error: msg(req, MSG_PER_DIEM_AUTO_DELETE_FORBIDDEN),
      });
      return;
    }
    const isRecorder = existing.recordedByUserId === user.id || existing.recordedByUserId === null;
    const statusOk = ["DRAFT", "ACTIVE"].includes(trip.status);
    // Ownership/permission gate — ADMIN+SUPER_ADMIN bypass ownership
    const ownershipOk =
      (canEditExpenses(deleteRole) && (isRecorder || deleteRole === "OWNER")) ||
      canManageAllTrips(user);
    if (!ownershipOk) {
      if (deleteRole === null) {
        res.status(403).json({ error: "Forbidden" });
      } else {
        res.status(403).json({ error: msg(req, MSG_EXPENSE_DELETE_OWN_ONLY) });
      }
      return;
    }
    // Lock gate — ADMIN respects the lock; only SUPER_ADMIN may delete on a locked trip
    if (!statusOk && !isSuperAdmin(user)) {
      res.status(403).json({ error: `${msg(req, MSG_EXPENSE_LOCKED_DELETE)} ${trip.status}` });
      return;
    }

    await db
      .update(dailyExpensesTable)
      .set({ deletedAt: new Date(), deletedById: user.id })
      .where(eq(dailyExpensesTable.id, params.data.expenseId));

    res.sendStatus(204);
  },
);

export default router;
