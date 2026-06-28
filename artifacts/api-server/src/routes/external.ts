import {
  Router,
  type IRouter,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  db,
  tripsTable,
  tripCollaboratorsTable,
  activitiesTable,
  dailyExpensesTable,
  attachmentsTable,
} from "@workspace/db";
import {
  CreateExternalTripBody,
  CreateExternalTripResponse,
  UpdateExternalTripParams,
  UpdateExternalTripBody,
  ListExternalTripsResponse,
  GetExternalTripParams,
  GetExternalTripResponse,
  CreateExternalActivityParams,
  CreateExternalActivityBody,
  UpdateExternalActivityParams,
  UpdateExternalActivityBody,
  DeleteExternalActivityParams,
  CreateExternalExpenseParams,
  CreateExternalExpenseBody,
  UpdateExternalExpenseParams,
  UpdateExternalExpenseBody,
  DeleteExternalExpenseParams,
  ExternalMutationResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { isExternalUser } from "../constants/external";
import { generateTripCode } from "../lib/tripCode";
import { toDateOnly } from "../lib/dates";
import {
  ObjectNotFoundError,
  ObjectStorageService,
  parseUploadOwnerId,
} from "../lib/objectStorage";

const router: IRouter = Router();

const objectStorage = new ObjectStorageService();

type AttachmentInput = { fileType: string; fileUrl: string };

/**
 * Keep only attachments that (a) live under the caller's own upload prefix and
 * (b) actually have a backing object in storage. Ownership alone is not enough:
 * a client can craft `/objects/uploads/<theirId>/<uuid>` for an object that was
 * never uploaded, which would persist a dangling attachment that 404s in the
 * detail/receipt viewer. We confirm existence here so broken links are dropped
 * before they ever reach the database.
 */
async function keepBackedOwnedAttachments(
  attachments: AttachmentInput[],
  ownerId: number,
): Promise<AttachmentInput[]> {
  const owned = attachments.filter(
    (a) => parseUploadOwnerId(a.fileUrl) === ownerId,
  );
  const backed: AttachmentInput[] = [];
  for (const a of owned) {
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
 * only for paths no longer referenced by any attachment row. Detaching a
 * receipt from an external expense (clearing or replacing the attachments)
 * otherwise leaves the underlying upload behind until the nightly orphan sweep
 * runs; freeing it here keeps storage tidy immediately. Failures (including a
 * missing object) are logged and swallowed so a storage hiccup never fails the
 * user's edit.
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
        { event: "EXTERNAL_RECEIPT_DELETE_FAILED", objectPath: url, err },
        "Failed to free detached external receipt object",
      );
    }
  }
}

/**
 * Gate every external route behind the external-user check. External accounts
 * (department = EXTERNAL_DEPT) use the activities-based model; everyone else is
 * an employee and must never reach these handlers, keeping the two experiences
 * fully isolated.
 */
function requireExternal(req: Request, res: Response, next: NextFunction): void {
  if (!isExternalUser(req.appUser)) {
    res.status(403).json({ error: "External users only" });
    return;
  }
  next();
}

type ExchangeRate = { currency: string; rate: number };

/**
 * Coerce a stored numeric column (amountLak / amountPaid / exchangeRate) to a
 * finite number, degrading any null, empty-string or malformed value to 0.
 * Without this guard a single bad row would poison plannedTotal/actualTotal
 * (and per-activity/per-category figures) with NaN.
 */
function toFiniteNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Like toFiniteNumber but preserves a genuine null (e.g. an activity with no
 * planned amount) while still rejecting malformed non-null values, which would
 * otherwise turn plannedTotal into NaN.
 */
function toFiniteOrNull(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Reject malformed monetary inputs before they reach daily_expenses. The amount
 * columns are doublePrecision, so a non-finite (NaN/±Infinity) or negative value
 * would persist and poison every downstream sum. zod.number().nonnegative() does
 * NOT reject Infinity (Infinity >= 0 is true), and JSON.parse("1e400") yields
 * Infinity, so a crafted body slips past schema validation. We assert here, at
 * write time, that amountPaid and exchangeRate are finite and in range and that
 * the derived amountLak is finite. Returns true when a 400 was already sent.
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

function lakRate(currency: string, rates: ExchangeRate[]): number {
  if (!currency || currency === "LAK") return 1;
  const r = rates.find((e) => e.currency === currency);
  return r && r.rate > 0 ? r.rate : 1;
}

/**
 * Load an external trip owned by the current user, or null. External users only
 * ever own their own trips (no collaboration), so ownership is a simple
 * ownerId match.
 */
async function loadOwnedTrip(tripId: number, userId: number) {
  const [trip] = await db
    .select()
    .from(tripsTable)
    .where(and(eq(tripsTable.id, tripId), isNull(tripsTable.deletedAt)));
  if (!trip || trip.ownerId !== userId) return null;
  return trip;
}

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------

router.post(
  "/external/trips",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const parsed = CreateExternalTripBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const data = parsed.data;
    const rates = data.exchangeRates ?? [];

    const projectCode = data.destination
      ? await generateTripCode(data.destination, new Date(data.startDate))
      : null;

    const [trip] = await db
      .insert(tripsTable)
      .values({
        ownerId: req.appUser!.id,
        tripName: data.tripName,
        destination: data.destination ?? null,
        projectCode,
        startDate: toDateOnly(data.startDate),
        endDate: toDateOnly(data.endDate),
        baseCurrency: "LAK",
        // External trips are immediately active: no draft/approval lifecycle.
        status: "ACTIVE",
        exchangeRates: rates,
        // No employee model: no per-diem, no participants.
        perDiemEnabled: false,
        participants: null,
      })
      .returning();

    await db
      .insert(tripCollaboratorsTable)
      .values({ tripId: trip.id, userId: req.appUser!.id, role: "OWNER" })
      .onConflictDoNothing();

    if (data.activities && data.activities.length > 0) {
      await db.insert(activitiesTable).values(
        data.activities
          .filter((a) => a.name.trim().length > 0)
          .map((a) => ({
            tripId: trip.id,
            name: a.name.trim(),
            plannedAmount: a.plannedAmount ?? null,
          })),
      );
    }

    res.json(CreateExternalTripResponse.parse({ id: trip.id }));
  },
);

router.get(
  "/external/trips",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const userId = req.appUser!.id;

    const trips = await db
      .select()
      .from(tripsTable)
      .where(and(eq(tripsTable.ownerId, userId), isNull(tripsTable.deletedAt)))
      .orderBy(desc(tripsTable.startDate));

    const tripIds = trips.map((t) => t.id);

    const plannedMap = new Map<number, number>();
    const actualMap = new Map<number, number>();
    const countMap = new Map<number, number>();

    if (tripIds.length > 0) {
      const planned = await db
        .select({
          tripId: activitiesTable.tripId,
          total: sql<number>`coalesce(sum(${activitiesTable.plannedAmount}), 0)`,
        })
        .from(activitiesTable)
        .where(inArray(activitiesTable.tripId, tripIds))
        .groupBy(activitiesTable.tripId);
      for (const row of planned)
        plannedMap.set(row.tripId, toFiniteNumber(row.total));

      const actual = await db
        .select({
          tripId: dailyExpensesTable.tripId,
          total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)`,
          count: sql<number>`count(*)`,
        })
        .from(dailyExpensesTable)
        .where(
          and(
            inArray(dailyExpensesTable.tripId, tripIds),
            isNull(dailyExpensesTable.deletedAt),
          ),
        )
        .groupBy(dailyExpensesTable.tripId);
      for (const row of actual) {
        actualMap.set(row.tripId, toFiniteNumber(row.total));
        countMap.set(row.tripId, toFiniteNumber(row.count));
      }
    }

    res.json(
      ListExternalTripsResponse.parse(
        trips.map((t) => ({
          id: t.id,
          tripName: t.tripName,
          destination: t.destination,
          startDate: t.startDate,
          endDate: t.endDate,
          baseCurrency: t.baseCurrency,
          plannedTotal: plannedMap.get(t.id) ?? 0,
          actualTotalLak: actualMap.get(t.id) ?? 0,
          expenseCount: countMap.get(t.id) ?? 0,
        })),
      ),
    );
  },
);

router.get(
  "/external/trips/:tripId",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = GetExternalTripParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const trip = await loadOwnedTrip(params.data.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }

    const activities = await db
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.tripId, trip.id))
      .orderBy(asc(activitiesTable.id));

    const expenseRows = await db
      .select()
      .from(dailyExpensesTable)
      .where(
        and(
          eq(dailyExpensesTable.tripId, trip.id),
          isNull(dailyExpensesTable.deletedAt),
        ),
      )
      .orderBy(desc(dailyExpensesTable.expenseDate), desc(dailyExpensesTable.id));

    const expenseIds = expenseRows.map((e) => e.id);
    const attMap = new Map<
      number,
      { id: number; fileType: string; fileUrl: string }[]
    >();
    if (expenseIds.length > 0) {
      const atts = await db
        .select()
        .from(attachmentsTable)
        .where(inArray(attachmentsTable.expenseId, expenseIds));
      for (const a of atts) {
        const list = attMap.get(a.expenseId) ?? [];
        list.push({ id: a.id, fileType: a.fileType, fileUrl: a.fileUrl });
        attMap.set(a.expenseId, list);
      }
    }

    const activityName = new Map<number, string>();
    for (const a of activities) activityName.set(a.id, a.name);

    const actualByActivity = new Map<number, number>();
    const actualByCategory = new Map<string, number>();
    let actualTotal = 0;

    const expenses = expenseRows.map((e) => {
      const amountLak = toFiniteNumber(e.amountLak);
      actualTotal += amountLak;
      if (e.activityId != null) {
        actualByActivity.set(
          e.activityId,
          (actualByActivity.get(e.activityId) ?? 0) + amountLak,
        );
      }
      const category = e.description ?? "";
      actualByCategory.set(
        category,
        (actualByCategory.get(category) ?? 0) + amountLak,
      );
      return {
        id: e.id,
        tripId: e.tripId,
        activityId: e.activityId,
        activityName:
          e.activityId != null ? (activityName.get(e.activityId) ?? null) : null,
        category,
        expenseDate: e.expenseDate,
        amountPaid: toFiniteNumber(e.amountPaid),
        currency: e.currency,
        exchangeRate: toFiniteNumber(e.exchangeRate),
        amountLak,
        remark: e.remark ?? null,
        attachments: attMap.get(e.id) ?? [],
      };
    });

    let plannedTotal = 0;
    const activitiesOut = activities.map((a) => {
      const planned = toFiniteOrNull(a.plannedAmount);
      if (planned != null) plannedTotal += planned;
      return {
        id: a.id,
        tripId: a.tripId,
        name: a.name,
        plannedAmount: planned,
        actualLak: actualByActivity.get(a.id) ?? 0,
      };
    });

    const byActivity = activities.map((a) => ({
      key: a.name,
      plannedAmount: toFiniteOrNull(a.plannedAmount),
      actualLak: actualByActivity.get(a.id) ?? 0,
    }));

    const byCategory = Array.from(actualByCategory.entries())
      .map(([key, actualLak]) => ({ key, plannedAmount: null, actualLak }))
      .sort((x, y) => y.actualLak - x.actualLak);

    res.json(
      GetExternalTripResponse.parse({
        trip: {
          id: trip.id,
          tripName: trip.tripName,
          destination: trip.destination,
          startDate: trip.startDate,
          endDate: trip.endDate,
          baseCurrency: trip.baseCurrency,
          exchangeRates: trip.exchangeRates ?? [],
        },
        activities: activitiesOut,
        expenses,
        summary: {
          plannedTotal,
          actualTotal,
          byActivity,
          byCategory,
        },
      }),
    );
  },
);

router.patch(
  "/external/trips/:tripId",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = UpdateExternalTripParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = UpdateExternalTripBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const trip = await loadOwnedTrip(params.data.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }

    // Only the rate table is editable here. Already-recorded expenses keep
    // their frozen exchangeRate/amountLak (no restatement); the new rates apply
    // solely to expenses recorded after this change.
    await db
      .update(tripsTable)
      .set({ exchangeRates: body.data.exchangeRates })
      .where(eq(tripsTable.id, trip.id));

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------

router.post(
  "/external/trips/:tripId/activities",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = CreateExternalActivityParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = CreateExternalActivityBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const trip = await loadOwnedTrip(params.data.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }

    await db.insert(activitiesTable).values({
      tripId: trip.id,
      name: body.data.name.trim(),
      plannedAmount: body.data.plannedAmount ?? null,
    });

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

router.patch(
  "/external/activities/:activityId",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = UpdateExternalActivityParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = UpdateExternalActivityBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    const [activity] = await db
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.id, params.data.activityId));
    if (!activity) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }
    const trip = await loadOwnedTrip(activity.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }

    const updates: { name?: string; plannedAmount?: number | null } = {};
    if (body.data.name !== undefined) updates.name = body.data.name.trim();
    if (body.data.plannedAmount !== undefined)
      updates.plannedAmount = body.data.plannedAmount ?? null;

    if (Object.keys(updates).length > 0) {
      await db
        .update(activitiesTable)
        .set(updates)
        .where(eq(activitiesTable.id, activity.id));
    }

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

router.delete(
  "/external/activities/:activityId",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = DeleteExternalActivityParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const [activity] = await db
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.id, params.data.activityId));
    if (!activity) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }
    const trip = await loadOwnedTrip(activity.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }

    // Detach any expenses referencing this activity (FK is ON DELETE SET NULL,
    // but be explicit so existing expenses are preserved as uncategorised).
    await db
      .update(dailyExpensesTable)
      .set({ activityId: null })
      .where(eq(dailyExpensesTable.activityId, activity.id));
    await db.delete(activitiesTable).where(eq(activitiesTable.id, activity.id));

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

async function resolveActivityId(
  tripId: number,
  activityId: number | null | undefined,
): Promise<number | null | undefined> {
  if (activityId == null) return activityId === null ? null : undefined;
  const [activity] = await db
    .select({ id: activitiesTable.id, tripId: activitiesTable.tripId })
    .from(activitiesTable)
    .where(eq(activitiesTable.id, activityId));
  if (!activity || activity.tripId !== tripId) return undefined;
  return activity.id;
}

router.post(
  "/external/trips/:tripId/expenses",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = CreateExternalExpenseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = CreateExternalExpenseBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const trip = await loadOwnedTrip(params.data.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    const data = body.data;

    let activityId: number | null = null;
    if (data.activityId != null) {
      const [activity] = await db
        .select({ id: activitiesTable.id, tripId: activitiesTable.tripId })
        .from(activitiesTable)
        .where(eq(activitiesTable.id, data.activityId));
      if (!activity || activity.tripId !== trip.id) {
        res.status(400).json({ error: "Invalid activity" });
        return;
      }
      activityId = activity.id;
    }

    const rates = (trip.exchangeRates ?? []) as ExchangeRate[];
    const exchangeRate = data.exchangeRate ?? lakRate(data.currency, rates);
    const amountLak = data.amountPaid * exchangeRate;

    if (rejectNonFiniteAmounts(res, data.amountPaid, exchangeRate, amountLak)) {
      return;
    }

    const [expense] = await db
      .insert(dailyExpensesTable)
      .values({
        tripId: trip.id,
        categoryId: null,
        activityId,
        // The free-typed category label is stored in description (no extra
        // column); the activity link carries the structured grouping.
        description: data.category.trim(),
        expenseDate: toDateOnly(data.expenseDate),
        amountPaid: data.amountPaid,
        currency: data.currency,
        exchangeRate,
        amountLak,
        remark: data.remark ?? null,
        recordedBy: req.appUser!.fullName,
        recordedByUserId: req.appUser!.id,
      })
      .returning();

    if (data.attachments && data.attachments.length > 0) {
      const safe = await keepBackedOwnedAttachments(
        data.attachments,
        req.appUser!.id,
      );
      if (safe.length > 0) {
        await db.insert(attachmentsTable).values(
          safe.map((a) => ({
            expenseId: expense.id,
            fileType: a.fileType,
            fileUrl: a.fileUrl,
          })),
        );
      }
    }

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

router.patch(
  "/external/expenses/:expenseId",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = UpdateExternalExpenseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = UpdateExternalExpenseBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    const [existing] = await db
      .select()
      .from(dailyExpensesTable)
      .where(
        and(
          eq(dailyExpensesTable.id, params.data.expenseId),
          isNull(dailyExpensesTable.deletedAt),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Expense not found" });
      return;
    }
    const trip = await loadOwnedTrip(existing.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Expense not found" });
      return;
    }
    const data = body.data;

    const rates = (trip.exchangeRates ?? []) as ExchangeRate[];
    const currency = data.currency ?? existing.currency;
    const amountPaid = data.amountPaid ?? Number(existing.amountPaid);
    const exchangeRate =
      data.exchangeRate ??
      (data.currency !== undefined
        ? lakRate(currency, rates)
        : Number(existing.exchangeRate));
    const amountLak = amountPaid * exchangeRate;

    if (rejectNonFiniteAmounts(res, amountPaid, exchangeRate, amountLak)) {
      return;
    }

    let activityIdUpdate: number | null | undefined = undefined;
    if (data.activityId !== undefined) {
      activityIdUpdate = await resolveActivityId(trip.id, data.activityId);
      if (activityIdUpdate === undefined && data.activityId !== null) {
        res.status(400).json({ error: "Invalid activity" });
        return;
      }
    }

    await db
      .update(dailyExpensesTable)
      .set({
        ...(activityIdUpdate !== undefined
          ? { activityId: activityIdUpdate }
          : {}),
        ...(data.category !== undefined
          ? { description: data.category.trim() }
          : {}),
        ...(data.expenseDate !== undefined
          ? { expenseDate: toDateOnly(data.expenseDate) }
          : {}),
        amountPaid,
        currency,
        exchangeRate,
        amountLak,
        ...(data.remark !== undefined ? { remark: data.remark ?? null } : {}),
      })
      .where(eq(dailyExpensesTable.id, existing.id));

    if (data.attachments !== undefined) {
      const oldAttachments = await db
        .select({ fileUrl: attachmentsTable.fileUrl })
        .from(attachmentsTable)
        .where(eq(attachmentsTable.expenseId, existing.id));

      await db
        .delete(attachmentsTable)
        .where(eq(attachmentsTable.expenseId, existing.id));
      const safe = await keepBackedOwnedAttachments(
        data.attachments,
        req.appUser!.id,
      );
      if (safe.length > 0) {
        await db.insert(attachmentsTable).values(
          safe.map((a) => ({
            expenseId: existing.id,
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

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

router.delete(
  "/external/expenses/:expenseId",
  requireAuth,
  requireExternal,
  async (req, res): Promise<void> => {
    const params = DeleteExternalExpenseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const [existing] = await db
      .select()
      .from(dailyExpensesTable)
      .where(
        and(
          eq(dailyExpensesTable.id, params.data.expenseId),
          isNull(dailyExpensesTable.deletedAt),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Expense not found" });
      return;
    }
    const trip = await loadOwnedTrip(existing.tripId, req.appUser!.id);
    if (!trip) {
      res.status(404).json({ error: "Expense not found" });
      return;
    }

    await db
      .update(dailyExpensesTable)
      .set({ deletedAt: new Date(), deletedById: req.appUser!.id })
      .where(eq(dailyExpensesTable.id, existing.id));

    // The expense row is only soft-deleted (audit trail), but its receipts are
    // now unreferenced. Remove the attachment rows and free the backing storage
    // objects so deleted-expense uploads don't leak forever (the orphan sweep
    // never reclaims them while the attachment rows survive).
    const attachments = await db
      .select({ fileUrl: attachmentsTable.fileUrl })
      .from(attachmentsTable)
      .where(eq(attachmentsTable.expenseId, existing.id));
    if (attachments.length > 0) {
      await db
        .delete(attachmentsTable)
        .where(eq(attachmentsTable.expenseId, existing.id));
      await freeDetachedReceipts(
        req,
        attachments.map((a) => a.fileUrl),
      );
    }

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

export default router;
