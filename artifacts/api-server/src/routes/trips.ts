import { Router, type IRouter } from "express";
import { desc, eq, asc, inArray, notInArray, and, gte, lte, ilike, or, count, sql, isNull, isNotNull } from "drizzle-orm";
import { tripEvents } from "../lib/tripEvents";
import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  exchangeLogsTable,
  tripStatusHistoryTable,
  tripTemplatesTable,
  tripSettlementsTable,
  perDiemRecordsTable,
  tripCollaboratorsTable,
  overseasAllowancesTable,
  type Trip,
  type User,
} from "@workspace/db";
import { getCountryCode, DESTINATION_LIST } from "../constants/destinations";
import {
  getTripRole,
  canSubmitTrip,
  canDeleteTrip,
  canInviteCollaborator,
  getCollaboratorList,
} from "../lib/tripPermissions";
import {
  generatePerDiemExpenses,
  deletePerDiemExpenses,
} from "../lib/perDiemExpenseGenerator";
import {
  generatePreTripExpenses,
  linkPreTripAttachments,
  capturePreTripAttachments,
} from "../lib/preTripExpenseGenerator";
import { isPreTripGroupExpense } from "../lib/expenseGrouping";
import { calculateTripSettlement } from "../services/settlementCalculator";
import { buildTripLedger } from "../services/ledgerBuilder";
import { computeReserveRemaining, isAdvanceCashCategory } from "../lib/advanceCash";
import {
  CreateTripBody,
  GetTripParams,
  GetTripResponse,
  UpdateTripParams,
  UpdateTripBody,
  UpdateTripResponse,
  DeleteTripParams,
  GetTripTimelineParams,
  GetTripTimelineResponse,
  GetTripSummaryParams,
  GetTripSummaryResponse,
  GetTripSettlementParams,
  GetTripSettlementResponse,
  ListExchangeLogsParams,
  ListExchangeLogsResponse,
  CreateExchangeLogParams,
  CreateExchangeLogBody,
  DeleteExchangeLogParams,
  UpdateExchangeLogParams,
  UpdateExchangeLogBody,
  SaveAsTemplateParams,
  SaveAsTemplateBody,
  SaveAsTemplateResponse,
  TripSettlementRecord,
} from "@workspace/api-zod";
import { requireAuth, canSeeAllTrips, isSuperAdmin, canManageAllTrips } from "../lib/auth";
import { createNotification } from "../lib/notifications";
import { toDateOnly } from "../lib/dates";
import { generateTripCode } from "../lib/tripCode";
import {
  budgetByTrips,
  spentByTrips,
  spentByCategories,
  topCategoryByTrips,
  hasOverBudgetByTrips,
  getOverBudgetTripIds,
  noBillCountByTrips,
  serializeTrip,
  serializeCategory,
  serializeExpense,
  participantNamesByUserId,
  attachmentsByExpenses,
  lakRate,
  buildParticipantUserIdResolver,
  toFiniteNumber,
} from "../lib/tripData";
import { computeBudgetSummary } from "@workspace/budget";
import {
  MSG_TRIP_NOT_FOUND,
  MSG_TRIP_LOCKED,
  MSG_TRIP_OWNER_ONLY,
  MSG_TRIP_STATUS_TRANSITION_FORBIDDEN,
  MSG_TRIP_MUST_BE_ACTIVE_FOR_EXCHANGE,
  MSG_TRIP_MUST_BE_ACTIVE_OR_DRAFT_TO_EDIT,
  MSG_TRIP_MUST_BE_ACTIVE_OR_DRAFT_TO_DELETE,
  MSG_REJECTION_REASON_REQUIRED,
  MSG_SETTLEMENT_NOT_FOUND,
  MSG_SETTLEMENT_ALREADY_RECORDED,
  MSG_PAYMENT_METHOD_REQUIRED,
  MSG_SALARY_DEDUCTION_REMARK_REQUIRED,
  MSG_BANK_REFERENCE_OR_PAYMENT_REMARK_REQUIRED,
  MSG_LINE_ITEM_NOT_FOUND,
  MSG_USER_NOT_FOUND,
  MSG_COLLABORATOR_ALREADY_EXISTS,
  MSG_COLLABORATOR_NOT_FOUND,
  MSG_CANNOT_CHANGE_OWNER_ROLE,
  MSG_CANNOT_REMOVE_SELF_AS_OWNER,
  MSG_CANNOT_REMOVE_OWNER,
  MSG_BANK_REFERENCE_REQUIRED,
  MSG_MUST_BE_OWNER,
  MSG_COLLABORATOR_PARAMS_REQUIRED,
  MSG_COLLABORATOR_ROLE_INVALID,
  MSG_EXCHANGE_SAME_CURRENCY,
  MSG_EXCHANGE_AMOUNT_OUT_OF_RANGE,
  MSG_NOTIF_TRIP_SUBMITTED,
  MSG_NOTIF_TRIP_RESUBMITTED,
  MSG_NOTIF_TRIP_APPROVED,
  MSG_NOTIF_TRIP_REJECTED,
  MSG_NOTIF_TRIP_CLEARED,
} from "../lib/messages";
import { msg } from "../lib/locale";

const router: IRouter = Router();

function isAdmin(user: User): boolean {
  return user.role === "ADMIN" || user.role === "SUPER_ADMIN";
}

async function loadTripWithOwner(
  tripId: number,
  includeDeleted = false,
): Promise<{ trip: Trip; ownerName: string } | null> {
  const [row] = await db
    .select({ trip: tripsTable, ownerName: usersTable.fullName })
    .from(tripsTable)
    .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
    .where(
      includeDeleted
        ? eq(tripsTable.id, tripId)
        : and(eq(tripsTable.id, tripId), isNull(tripsTable.deletedAt)),
    );
  return row ?? null;
}

/**
 * Grant VIEWER plan access to every participant that maps to a real user
 * account. Called on trip create and whenever the roster changes on update.
 * onConflictDoNothing makes this add-only: the owner's OWNER row and any
 * manually granted EDITOR/VIEWER rows are never overwritten or downgraded.
 */
async function addParticipantViewers(
  tripId: number,
  participants:
    | { userId?: number | null }[]
    | null
    | undefined,
  ownerId: number,
): Promise<void> {
  if (!participants || participants.length === 0) return;
  const userIds = [
    ...new Set(
      participants
        .map((p) => p.userId)
        .filter((id): id is number => id != null && id !== ownerId),
    ),
  ];
  if (userIds.length === 0) return;
  await db
    .insert(tripCollaboratorsTable)
    .values(userIds.map((userId) => ({ tripId, userId, role: "VIEWER" as const })))
    .onConflictDoNothing();
}

// ── List-trips query param helpers ─────────────────────────────────────────

const VALID_TRIP_STATUSES = ["DRAFT", "ACTIVE", "SUBMITTED", "APPROVED", "CLEARED", "REJECTED"];
const VALID_SORT_FIELDS = ["created_at", "start_date", "end_date", "trip_name"];

function parseListTripsQuery(q: Record<string, string | undefined>) {
  const page = Math.max(1, parseInt(String(q.page ?? "1")) || 1);
  const rawLimit = parseInt(String(q.limit ?? "20")) || 20;
  const limit = Math.min(100, Math.max(1, rawLimit));
  const statusRaw = q.status ? q.status.split(",").map((s) => s.trim()).filter(Boolean) : null;
  if (statusRaw && !statusRaw.every((s) => VALID_TRIP_STATUSES.includes(s))) {
    return { error: "Invalid status filter value" } as const;
  }
  const sortByRaw = q.sortBy ?? "";
  const sortBy = VALID_SORT_FIELDS.includes(sortByRaw) ? sortByRaw : "created_at";
  const sortOrder: "asc" | "desc" = q.sortOrder === "asc" ? "asc" : "desc";
  const hasOverBudget = q.hasOverBudget === "1" || q.hasOverBudget === "true";
  return {
    page,
    limit,
    statusFilter: statusRaw,
    from: q.from ?? null,
    to: q.to ?? null,
    department: q.department ?? null,
    destination: q.destination ?? null,
    ownerId: q.ownerId ? parseInt(q.ownerId) || null : null,
    searchQ: q.q ?? null,
    sortBy,
    sortOrder,
    hasOverBudget,
  };
}

/**
 * Special `destination` query value meaning "any domestic (non-overseas)
 * destination". The client sends this for the single "ພາຍໃນ (Domestic)"
 * filter option instead of a per-province value.
 */
export const DOMESTIC_DESTINATION_FILTER = "__domestic__";

router.get("/trips", requireAuth, async (req, res): Promise<void> => {
  const user = req.appUser!;
  const parsed = parseListTripsQuery(req.query as Record<string, string | undefined>);
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const { page, limit, statusFilter, from, to, department, destination, ownerId, searchQ, sortBy, sortOrder, hasOverBudget } = parsed;
  const canSeeAll = canSeeAllTrips(user) || user.role === "MANAGER";
  const offset = (page - 1) * limit;

  // When filtering by over-budget, pre-fetch the matching trip IDs
  let overBudgetTripIds: number[] | null = null;
  if (hasOverBudget) {
    overBudgetTripIds = await getOverBudgetTripIds();
    // If none are over budget, return empty immediately
    if (overBudgetTripIds.length === 0) {
      res.json({
        data: [],
        pagination: { page, limit, total: 0, totalPages: 1, hasNext: false, hasPrev: false },
        filters: { hasOverBudget: true },
      });
      return;
    }
  }

  const conditions = [isNull(tripsTable.deletedAt)];
  // For non-admin users: only show trips where user has a collaborator row
  if (!canSeeAll) conditions.push(isNotNull(tripCollaboratorsTable.role));
  if (overBudgetTripIds !== null) conditions.push(inArray(tripsTable.id, overBudgetTripIds));
  if (!hasOverBudget && statusFilter && statusFilter.length > 0) conditions.push(inArray(tripsTable.status, statusFilter));
  if (from) conditions.push(gte(tripsTable.startDate, from));
  if (to) conditions.push(lte(tripsTable.startDate, to));
  if (canSeeAll && department) conditions.push(eq(usersTable.department, department));
  if (destination === DOMESTIC_DESTINATION_FILTER) {
    // "Domestic" = any destination that is not one of the overseas country
    // labels (Lao provinces and legacy free-text destinations).
    conditions.push(notInArray(tripsTable.destination, DESTINATION_LIST.map((d) => d.label)));
  } else if (destination) {
    conditions.push(eq(tripsTable.destination, destination));
  }
  if (canSeeAll && ownerId) conditions.push(eq(tripsTable.ownerId, ownerId));
  if (searchQ) {
    const pattern = `%${searchQ}%`;
    conditions.push(
      or(
        ilike(tripsTable.tripName, pattern),
        ilike(tripsTable.destination, pattern),
        ilike(tripsTable.projectCode, pattern),
        // Creator (owner) full name — usersTable is inner-joined on ownerId.
        ilike(usersTable.fullName, pattern),
        // Trip-leader name stored inside the participants JSON snapshot.
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(${tripsTable.participants}, '[]'::jsonb)) AS p WHERE p->>'role' = 'LEADER' AND p->>'userName' ILIKE ${pattern})`,
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const sortColumnMap: Record<string, typeof tripsTable.createdAt | typeof tripsTable.startDate | typeof tripsTable.endDate | typeof tripsTable.tripName> = {
    created_at: tripsTable.createdAt,
    start_date: tripsTable.startDate,
    end_date: tripsTable.endDate,
    trip_name: tripsTable.tripName,
  };
  const sortColumn = sortColumnMap[sortBy] ?? tripsTable.createdAt;
  const orderExpr = sortOrder === "asc" ? asc(sortColumn) : desc(sortColumn);

  const [trips, countRows] = await Promise.all([
    db
      .select({ trip: tripsTable, ownerName: usersTable.fullName, ownerAvatarUrl: usersTable.avatarUrl, myRole: tripCollaboratorsTable.role })
      .from(tripsTable)
      .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
      .leftJoin(
        tripCollaboratorsTable,
        and(
          eq(tripCollaboratorsTable.tripId, tripsTable.id),
          eq(tripCollaboratorsTable.userId, user.id),
        ),
      )
      .where(whereClause)
      .orderBy(orderExpr)
      .limit(limit)
      .offset(offset),
    db
      .select({ total: count() })
      .from(tripsTable)
      .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
      .leftJoin(
        tripCollaboratorsTable,
        and(
          eq(tripCollaboratorsTable.tripId, tripsTable.id),
          eq(tripCollaboratorsTable.userId, user.id),
        ),
      )
      .where(whereClause),
  ]);

  const total = countRows[0]?.total ?? 0;
  const tripIds = trips.map((t) => t.trip.id);
  const [budgetMap, spentMap, topCatMap, overBudgetMap, noBillCountMap] = await Promise.all([
    budgetByTrips(tripIds),
    spentByTrips(tripIds),
    topCategoryByTrips(tripIds),
    hasOverBudgetByTrips(tripIds),
    noBillCountByTrips(tripIds),
  ]);

  // Which participant users have an uploaded avatar — lets the client render
  // real photos in the card avatar stacks without probing per-user endpoints.
  const participantUserIds = new Set<number>();
  for (const { trip } of trips) {
    for (const p of (trip.participants ?? [])) {
      if (p.userId != null) participantUserIds.add(p.userId);
    }
  }
  let participantAvatarIds = new Set<number>();
  if (participantUserIds.size > 0) {
    const avatarRows = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(and(inArray(usersTable.id, Array.from(participantUserIds)), isNotNull(usersTable.avatarUrl)));
    participantAvatarIds = new Set(avatarRows.map((r) => r.id));
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));
  res.json({
    data: trips.map(({ trip, ownerName, ownerAvatarUrl, myRole }) => {
      const serialized = serializeTrip(trip, ownerName, budgetMap.get(trip.id) ?? 0, spentMap.get(trip.id) ?? 0, noBillCountMap.get(trip.id) ?? 0);
      return {
        ...serialized,
        participants: serialized.participants?.map((p) => ({
          ...p,
          hasAvatar: p.userId != null && participantAvatarIds.has(p.userId),
        })),
        ownerHasAvatar: ownerAvatarUrl != null,
        topCategory: topCatMap.get(trip.id) ?? null,
        hasOverBudget: overBudgetMap.get(trip.id) ?? false,
        myRole: (myRole ?? null) as "OWNER" | "EDITOR" | "VIEWER" | null,
      };
    }),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
    filters: {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(department && canSeeAll ? { department } : {}),
      ...(destination ? { destination } : {}),
      ...(searchQ ? { q: searchQ } : {}),
    },
  });
});

router.post("/trips", requireAuth, async (req, res): Promise<void> => {
  const parsed = CreateTripBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const data = parsed.data;

  const rates = data.exchangeRates ?? [];
  if (rates.some((r) => !r.currency || !(r.rate > 0))) {
    res
      .status(400)
      .json({ error: "Each exchange rate must have a currency and a rate greater than 0" });
    return;
  }

  // Validate templateId before inserting the trip to avoid orphan rows.
  // Always fetch+validate when provided; explicit categories take precedence for insertion.
  let templateRows: (typeof tripTemplatesTable.$inferSelect)[] = [];
  if (data.templateId != null) {
    templateRows = await db
      .select()
      .from(tripTemplatesTable)
      .where(eq(tripTemplatesTable.id, data.templateId));
    if (templateRows.length === 0) {
      res.status(400).json({ error: "Template not found" });
      return;
    }
  }

  const canSetNoBillLimit = isAdmin(req.appUser!);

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
      baseCurrency: data.baseCurrency ?? "LAK",
      status: data.status ?? "DRAFT",
      exchangeRates: rates,
      participants: data.participants ? (data.participants as unknown as typeof tripsTable.$inferInsert["participants"]) : null,
      ...(canSetNoBillLimit && data.noBillLimitLak !== undefined ? { noBillLimitLak: data.noBillLimitLak ?? null } : {}),
    })
    .returning();

  // Record the initial status in the history so the "created as X" event is
  // always visible (PDF Status History section, in-app timeline), even for
  // trips created directly in a non-DRAFT status. Convention: fromStatus ===
  // toStatus marks a creation row (renderers show it as "created as X").
  await db.insert(tripStatusHistoryTable).values({
    tripId: trip.id,
    fromStatus: trip.status,
    toStatus: trip.status,
    changedById: req.appUser!.id,
    changedByName: req.appUser!.fullName,
    note: null,
  });

  // Seed the OWNER collaborator row for new trips
  await db
    .insert(tripCollaboratorsTable)
    .values({ tripId: trip.id, userId: req.appUser!.id, role: "OWNER" })
    .onConflictDoNothing();

  // Travellers picked as participants automatically get VIEWER access to the
  // plan (same mechanism as an invited collaborator). onConflictDoNothing keeps
  // the owner's OWNER row and never downgrades an existing role.
  await addParticipantViewers(trip.id, data.participants, req.appUser!.id);

  // Attachments uploaded on the flight/accommodation/visa category blocks at
  // plan creation. Populated below (keyed by the inserted budget row id) and
  // linked to the auto-generated pre-trip expenses once those are created.
  const preTripAttachmentPlan: {
    categoryId: number;
    attachments: { fileType: string; fileUrl: string }[];
  }[] = [];

  if (data.categories && data.categories.length > 0) {
    const resolveParticipantUserId = buildParticipantUserIdResolver(
      (data.participants ?? null) as
        | { userId?: number | null; userName?: string | null }[]
        | null,
    );
    const insertedCategories = await db
      .insert(budgetCategoriesTable)
      .values(
        data.categories.map((c) => {
          const currency = c.currency ?? "LAK";
          return {
            tripId: trip.id,
            categoryName: c.categoryName,
            subItem: c.subItem ?? null,
            participantUserId: resolveParticipantUserId(c.subItem),
            allocatedAmount: c.allocatedAmount,
            currency,
            rateSnapshot: lakRate(currency, rates),
          };
        }),
      )
      .returning({ id: budgetCategoriesTable.id });
    // INSERT ... RETURNING preserves the VALUES order, so the returned ids line
    // up with data.categories by index.
    data.categories.forEach((c, idx) => {
      const inserted = insertedCategories[idx];
      if (inserted && c.attachments && c.attachments.length > 0) {
        preTripAttachmentPlan.push({
          categoryId: inserted.id,
          attachments: c.attachments,
        });
      }
    });
  } else if (templateRows.length > 0) {
    const template = templateRows[0];
    const templateCategories = (template.categories ?? []) as { categoryName: string; allocatedAmount: number }[];
    if (templateCategories.length > 0) {
      const tripBase = data.baseCurrency ?? "LAK";
      const templateBase = template.baseCurrency;
      await db.insert(budgetCategoriesTable).values(
        templateCategories.map((c) => {
          let convertedAmount = c.allocatedAmount;
          if (templateBase !== tripBase) {
            const amountInLak = c.allocatedAmount * lakRate(templateBase, rates);
            const tripBaseRate = lakRate(tripBase, rates);
            convertedAmount = tripBaseRate > 0 ? amountInLak / tripBaseRate : amountInLak;
          }
          return {
            tripId: trip.id,
            categoryName: c.categoryName,
            subItem: null,
            allocatedAmount: convertedAmount,
            currency: tripBase,
            rateSnapshot: lakRate(tripBase, rates),
          };
        }),
      );
    }
  }

  // Trips may be created directly in ACTIVE status (not only via the
  // DRAFT→ACTIVE transition), which would otherwise bypass per-diem
  // auto-generation. Generate here too. Idempotent and a no-op when
  // per-diem is disabled or there are no participants. Guarded so a
  // generation failure never fails the (already-committed) trip creation;
  // it can be regenerated later via a plan edit or the backfill script.
  if (trip.status === "ACTIVE") {
    try {
      await generatePerDiemExpenses(trip.id);
    } catch (err) {
      req.log.error(
        { err, tripId: trip.id },
        "create-trip: per-diem auto-generation failed (non-fatal)",
      );
    }
    try {
      await generatePreTripExpenses(trip.id);
      await linkPreTripAttachments(trip.id, preTripAttachmentPlan);
    } catch (err) {
      req.log.error(
        { err, tripId: trip.id },
        "create-trip: pre-trip auto-generation failed (non-fatal)",
      );
    }
  }

  const budgetMap = await budgetByTrips([trip.id]);

  const insertedCategories = await db
    .select()
    .from(budgetCategoriesTable)
    .where(eq(budgetCategoriesTable.tripId, trip.id))
    .orderBy(asc(budgetCategoriesTable.id));

  const tripRates = trip.exchangeRates ?? [];
  const serializedCategories = insertedCategories.map((c) =>
    serializeCategory(c, 0, tripRates),
  );

  res
    .status(201)
    .json(
      GetTripResponse.parse(
        buildTripDetail(trip, req.appUser!.fullName, budgetMap.get(trip.id) ?? 0, 0, serializedCategories, "OWNER"),
      ),
    );
});

function buildTripDetail(
  trip: Trip,
  ownerName: string,
  totalBudget: number,
  totalSpent: number,
  categories: ReturnType<typeof serializeCategory>[],
  myRole?: "OWNER" | "EDITOR" | "VIEWER" | null,
) {
  return { ...serializeTrip(trip, ownerName, totalBudget, totalSpent), categories, myRole: myRole ?? null };
}

router.get("/trips/:tripId", requireAuth, async (req, res): Promise<void> => {
  const params = GetTripParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const row = await loadTripWithOwner(params.data.tripId);
  if (!row) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }
  const user = req.appUser!;
  const viewRole = await getTripRole(row.trip.id, user.id);
  if (viewRole === null && user.id !== row.trip.ownerId && !canSeeAllTrips(user)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  // The trip owner always has OWNER rights even without an explicit
  // trip_collaborators row; surface that in myRole so the client keeps full
  // edit access rather than being forced read-only.
  const effectiveRole =
    viewRole ?? (user.id === row.trip.ownerId ? "OWNER" : null);

  const categories = await db
    .select()
    .from(budgetCategoriesTable)
    .where(eq(budgetCategoriesTable.tripId, row.trip.id))
    .orderBy(asc(budgetCategoriesTable.id));
  const spentMap = await spentByCategories(row.trip.id);

  const tripRates = row.trip.exchangeRates ?? [];
  const serializedCategories = categories.map((c) =>
    serializeCategory(c, spentMap.get(c.id) ?? 0, tripRates),
  );
  const totalBudget = serializedCategories.reduce(
    (s, c) => s + c.allocatedAmountLak,
    0,
  );
  const tripSpent = await spentByTrips([row.trip.id]);

  // Enrich participants with gender/nickName (for display) and the overseas USD
  // accommodation rate when the trip has a destination.
  let enrichedTrip = row.trip;
  if (row.trip.participants?.length) {
    const participants = row.trip.participants as {
      userId?: number | null;
      levelNumber?: number | null;
      [key: string]: unknown;
    }[];

    // Look up gender/nickName for participants that map to a user record.
    const participantUserIds = Array.from(
      new Set(participants.map((p) => p.userId).filter((id): id is number => id != null)),
    );
    const userInfoById = new Map<number, { nickName: string | null; gender: string | null }>();
    if (participantUserIds.length > 0) {
      const userRows = await db
        .select({
          id: usersTable.id,
          nickName: usersTable.nickName,
          gender: usersTable.gender,
        })
        .from(usersTable)
        .where(inArray(usersTable.id, participantUserIds));
      for (const u of userRows) {
        userInfoById.set(u.id, { nickName: u.nickName ?? null, gender: u.gender ?? null });
      }
    }

    // Overseas USD accommodation rate, keyed by level, when applicable.
    let overseasByLevel: Map<number, number> | null = null;
    if (row.trip.destination) {
      const countryCode = getCountryCode(row.trip.destination);
      if (countryCode) {
        const overseasRows = await db
          .select()
          .from(overseasAllowancesTable)
          .where(eq(overseasAllowancesTable.countryCode, countryCode));
        if (overseasRows.length > 0) {
          overseasByLevel = new Map(overseasRows.map((o) => [o.level, o.accommodationRate]));
        }
      }
    }

    const enrichedParticipants = participants.map((p) => {
      const info = p.userId != null ? userInfoById.get(p.userId) : undefined;
      return {
        ...p,
        nickName: info?.nickName ?? (p.nickName as string | null | undefined) ?? null,
        gender: info?.gender ?? (p.gender as string | null | undefined) ?? null,
        ...(overseasByLevel
          ? {
              accommodationRateUsd:
                p.levelNumber != null ? (overseasByLevel.get(p.levelNumber) ?? null) : null,
            }
          : {}),
      };
    });
    enrichedTrip = {
      ...row.trip,
      participants: enrichedParticipants as unknown as typeof row.trip.participants,
    };
  }

  res.json(
    GetTripResponse.parse(
      buildTripDetail(
        enrichedTrip,
        row.ownerName,
        totalBudget,
        tripSpent.get(row.trip.id) ?? 0,
        serializedCategories,
        effectiveRole,
      ),
    ),
  );
});

router.patch("/trips/:tripId", requireAuth, async (req, res): Promise<void> => {
  const params = UpdateTripParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateTripBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { tripId } = params.data;
  const row = await loadTripWithOwner(tripId);
  if (!row) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }
  const user = req.appUser!;
  if (row.trip.ownerId !== user.id && !canManageAllTrips(user)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  if (
    parsed.data.exchangeRates !== undefined &&
    parsed.data.exchangeRates.some((r) => !r.currency || !(r.rate > 0))
  ) {
    res
      .status(400)
      .json({ error: "Each exchange rate must have a currency and a rate greater than 0" });
    return;
  }

  const { startDate, endDate, replaceCategories, participants: newParticipants, noBillLimitLak: noBillLimitLakInput, ...restUpdate } = parsed.data;
  const canSetLimit = isAdmin(user);

  const isPlanMutation =
    replaceCategories != null ||
    parsed.data.destination !== undefined ||
    startDate !== undefined ||
    endDate !== undefined ||
    parsed.data.baseCurrency !== undefined ||
    parsed.data.tripName !== undefined ||
    parsed.data.exchangeRates !== undefined;

  // Plan edits are frozen once the trip is locked (SUBMITTED/APPROVED/CLEARED).
  // ADMIN bypasses ownership but still respects the lock; only SUPER_ADMIN may
  // edit a locked trip's plan (matches the LOCKED_STATUSES rule for expenses).
  if (
    isPlanMutation &&
    LOCKED_TRIP_STATUSES.includes(row.trip.status as (typeof LOCKED_TRIP_STATUSES)[number]) &&
    !isSuperAdmin(user)
  ) {
    res.status(403).json({ error: msg(req, MSG_TRIP_LOCKED) });
    return;
  }

  const existingSpentMap = isPlanMutation
    ? await spentByTrips([tripId])
    : new Map<number, number>();
  const hasExpenses = (existingSpentMap.get(tripId) ?? 0) > 0;

  // Wrap the UPDATE (and category changes) in a transaction so that
  // pg_try_advisory_xact_lock runs on the same connection — safe with a pool.
  // The lock is released automatically when the transaction commits/rolls back.
  // If two concurrent requests race, the second finds the lock contended and
  // we surface a 409 via a sentinel error code.
  // Attachments carried on the edited flight/accommodation/visa category rows,
  // keyed by the newly-inserted budget row id. Populated inside the transaction
  // (once the replacement categories have ids) and re-linked to the regenerated
  // pre-trip expenses after commit. Mirrors the create flow.
  const preTripAttachmentPlan: {
    categoryId: number;
    attachments: { fileType: string; fileUrl: string }[];
  }[] = [];

  let updated: typeof tripsTable.$inferSelect;
  try {
    [updated] = await db.transaction(async (tx) => {
      const lockResult = await tx.execute(
        sql`SELECT pg_try_advisory_xact_lock(${tripId}::bigint) AS acquired`,
      );
      if (!(lockResult.rows[0] as { acquired: boolean }).acquired) {
        const err = new Error("concurrent trip update") as Error & { code: string };
        err.code = "CONCURRENT_UPDATE";
        throw err;
      }

      const [txUpdated] = await tx
        .update(tripsTable)
        .set({
          ...restUpdate,
          ...(startDate !== undefined ? { startDate: toDateOnly(startDate) } : {}),
          ...(endDate !== undefined ? { endDate: toDateOnly(endDate) } : {}),
          ...(isPlanMutation && hasExpenses ? { planEdited: true } : {}),
          ...(newParticipants !== undefined ? { participants: newParticipants as unknown as typeof tripsTable.$inferInsert["participants"] } : {}),
          ...(canSetLimit && noBillLimitLakInput !== undefined ? { noBillLimitLak: noBillLimitLakInput ?? null } : {}),
        })
        .where(eq(tripsTable.id, tripId))
        .returning();

      if (replaceCategories != null) {
        // Snapshot the outgoing budget rows BEFORE deleting them so recorded
        // expenses can be re-pointed at the replacement rows. Without this,
        // the FK's ON DELETE SET NULL orphans every expense's categoryId on
        // each plan edit — reserve (ເງິນແຮ) ledgers and per-category "spent"
        // figures silently drop all previously recorded expenses.
        const oldCategories = await tx
          .select({
            id: budgetCategoriesTable.id,
            categoryName: budgetCategoriesTable.categoryName,
            subItem: budgetCategoriesTable.subItem,
            participantUserId: budgetCategoriesTable.participantUserId,
          })
          .from(budgetCategoriesTable)
          .where(eq(budgetCategoriesTable.tripId, txUpdated.id));
        // NOTE: the old rows are deleted only AFTER the replacements are
        // inserted and expenses re-pointed — deleting first would trigger the
        // FK's ON DELETE SET NULL and null out every expense's categoryId
        // before the remap can see it.
        if (replaceCategories.length > 0) {
          const rates = (txUpdated.exchangeRates ?? []) as {
            currency: string;
            rate: number;
          }[];
          // Resolve against the trip's current participants (the just-updated
          // snapshot reflects any rename/roster change in this same request).
          const resolveParticipantUserId = buildParticipantUserIdResolver(
            (txUpdated.participants ?? null) as
              | { userId?: number | null; userName?: string | null }[]
              | null,
          );
          const insertedCategories = await tx
            .insert(budgetCategoriesTable)
            .values(
              replaceCategories.map((c) => {
                const currency = c.currency ?? "LAK";
                return {
                  tripId: txUpdated.id,
                  categoryName: c.categoryName,
                  subItem: c.subItem ?? null,
                  participantUserId: resolveParticipantUserId(c.subItem),
                  allocatedAmount: c.allocatedAmount,
                  currency,
                  rateSnapshot: lakRate(currency, rates),
                };
              }),
            )
            .returning({ id: budgetCategoriesTable.id });
          // INSERT ... RETURNING preserves VALUES order, so the returned ids
          // line up with replaceCategories by index (mirrors the create flow).
          replaceCategories.forEach((c, idx) => {
            const inserted = insertedCategories[idx];
            if (inserted && c.attachments && c.attachments.length > 0) {
              preTripAttachmentPlan.push({
                categoryId: inserted.id,
                attachments: c.attachments,
              });
            }
          });

          // Re-point recorded expenses from the deleted budget rows onto the
          // matching replacement rows so plan edits never orphan spend data.
          // Match precedence per old row:
          //   1. same categoryName + subItem (row kept as-is / amount edited)
          //   2. same categoryName + participantUserId (sub-item renamed)
          //   3. same categoryName only when the name maps to a single new row
          //      (e.g. the lone ເງິນແຮ reserve row) — ambiguous names skip.
          const newRows = replaceCategories.map((c, idx) => ({
            id: insertedCategories[idx]?.id,
            categoryName: c.categoryName,
            subItem: c.subItem ?? null,
            participantUserId: resolveParticipantUserId(c.subItem),
          }));
          const byNameSub = new Map<string, number>();
          const byNameUser = new Map<string, number>();
          const byName = new Map<string, number | null>();
          for (const r of newRows) {
            if (r.id == null) continue;
            byNameSub.set(`${r.categoryName}\u0000${r.subItem ?? ""}`, r.id);
            if (r.participantUserId != null) {
              const k = `${r.categoryName}\u0000u${r.participantUserId}`;
              if (!byNameUser.has(k)) byNameUser.set(k, r.id);
            }
            // null marks an ambiguous name (multiple new rows share it).
            byName.set(r.categoryName, byName.has(r.categoryName) ? null : r.id);
          }
          for (const old of oldCategories) {
            const newId =
              byNameSub.get(`${old.categoryName}\u0000${old.subItem ?? ""}`) ??
              (old.participantUserId != null
                ? byNameUser.get(`${old.categoryName}\u0000u${old.participantUserId}`)
                : undefined) ??
              byName.get(old.categoryName) ??
              undefined;
            if (newId != null && newId !== old.id) {
              await tx
                .update(dailyExpensesTable)
                .set({ categoryId: newId })
                .where(
                  and(
                    eq(dailyExpensesTable.tripId, txUpdated.id),
                    eq(dailyExpensesTable.categoryId, old.id),
                  ),
                );
            }
          }
        }
        // Now that expenses point at the replacements, drop the old rows.
        // Expenses whose category truly disappeared from the plan fall back
        // to NULL via the FK — the intended behaviour for removed categories.
        if (oldCategories.length > 0) {
          await tx.delete(budgetCategoriesTable).where(
            inArray(
              budgetCategoriesTable.id,
              oldCategories.map((c) => c.id),
            ),
          );
        }
      }

      return [txUpdated];
    });
  } catch (err: unknown) {
    // Sentinel thrown when pg_try_advisory_xact_lock returns false: two concurrent
    // plan-edit requests raced for this trip.
    if ((err as { code?: string })?.code === "CONCURRENT_UPDATE") {
      res.status(409).json({
        error: "A concurrent update is already in progress for this trip. Please try again.",
      });
      return;
    }
    throw err;
  }

  // Keep plan viewers in sync when the traveller roster changes: any newly
  // added participant gets VIEWER access (add-only — existing OWNER/EDITOR rows
  // are preserved and roster removals never strip a manually granted role).
  if (newParticipants !== undefined) {
    await addParticipantViewers(updated.id, newParticipants, updated.ownerId);
  }

  // When an already-activated trip's budget plan is edited, the per-diem
  // amounts may have changed — drop the auto-generated per-diem rows and
  // recreate them from the new plan so actuals stay in sync.
  // A roster-only edit (participants changed without touching categories/dates)
  // must also regenerate: a removed traveller's stale auto per-diem row would
  // otherwise linger.
  if ((isPlanMutation || newParticipants !== undefined) && updated.status === "ACTIVE") {
    await deletePerDiemExpenses(updated.id);
    await generatePerDiemExpenses(updated.id);
    // Only re-sync the auto-deducted flight/accommodation/visa "already paid"
    // rows when the plan's categories were actually replaced — that is the only
    // edit that changes the pre-trip budget rows (and their supporting docs).
    // Destination/date-only edits leave the pre-trip categories untouched, so
    // regenerating there would needlessly churn expenses (and their attachments).
    if (replaceCategories != null) {
      // delete + regenerate is handled internally, which also clears the
      // previous attachment rows so nothing is orphaned.
      await generatePreTripExpenses(updated.id);
      // Re-link the supporting documents from the edited plan (add/replace/remove
      // is expressed by what the client sends: the full keep-list re-links, an
      // empty list clears).
      if (preTripAttachmentPlan.length > 0) {
        await linkPreTripAttachments(updated.id, preTripAttachmentPlan);
      }
    }
  }

  const categories = await db
    .select()
    .from(budgetCategoriesTable)
    .where(eq(budgetCategoriesTable.tripId, updated.id))
    .orderBy(asc(budgetCategoriesTable.id));
  const spentMap = await spentByCategories(updated.id);
  const updatedRates = updated.exchangeRates ?? [];
  const serializedCategories = categories.map((c) =>
    serializeCategory(c, spentMap.get(c.id) ?? 0, updatedRates),
  );
  const totalBudget = serializedCategories.reduce(
    (s, c) => s + c.allocatedAmountLak,
    0,
  );
  const tripSpent = await spentByTrips([updated.id]);

  res.json(
    UpdateTripResponse.parse(
      buildTripDetail(
        updated,
        row.ownerName,
        totalBudget,
        tripSpent.get(updated.id) ?? 0,
        serializedCategories,
      ),
    ),
  );
});

router.post("/trips/:tripId/status", requireAuth, async (req, res): Promise<void> => {
  const params = GetTripParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const { status, reason, paymentMethod, bankReference, paymentNote } = req.body as {
    status: string;
    reason?: string;
    paymentMethod?: string;
    bankReference?: string;
    paymentNote?: string;
  };
  const validStatuses = ["DRAFT", "ACTIVE", "SUBMITTED", "APPROVED", "CLEARED", "REJECTED"];
  if (!status || !validStatuses.includes(status)) {
    res.status(400).json({ error: "Invalid status" });
    return;
  }
  if (status === "REJECTED" && (!reason || reason.trim() === "")) {
    res.status(400).json({ error: msg(req, MSG_REJECTION_REASON_REQUIRED) });
    return;
  }
  const row = await loadTripWithOwner(params.data.tripId);
  if (!row) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }
  const user = req.appUser!;
  const currentStatus = row.trip.status;
  const collabRole = await getTripRole(row.trip.id, user.id);
  const isOwner = row.trip.ownerId === user.id || canSubmitTrip(collabRole);
  const isManager = user.role === "PRESIDENT" || user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const isFinance = user.role === "FINANCE" || user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  // Block access entirely if not a collaborator and not a privileged role
  if (collabRole === null && !isManager && !isFinance) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // For APPROVE/REJECT: if a specific approver is assigned, only they (or SUPER_ADMIN) can act
  const assignedApproverId = row.trip.approverId ?? null;
  const isAssignedApprover =
    assignedApproverId != null ? user.id === assignedApproverId : isManager;

  let allowed = false;
  if (isOwner && currentStatus === "DRAFT" && status === "ACTIVE") allowed = true;
  if (isOwner && currentStatus === "ACTIVE" && status === "SUBMITTED") allowed = true;
  // Only the assigned approver (or SUPER_ADMIN) can approve
  if (isAssignedApprover && currentStatus === "SUBMITTED" && status === "APPROVED") allowed = true;
  // Allow a manager/president who owns the trip to approve their own submission
  if (isOwner && isManager && currentStatus === "SUBMITTED" && status === "APPROVED") allowed = true;
  // Only the assigned approver (or SUPER_ADMIN) can reject
  if (isAssignedApprover && (currentStatus === "SUBMITTED" || currentStatus === "APPROVED") && status === "REJECTED") allowed = true;
  // Legacy: allow manager to reset to DRAFT (kept for backward compat / admin use)
  if (isManager && (currentStatus === "SUBMITTED" || currentStatus === "APPROVED") && status === "DRAFT") allowed = true;
  if (isFinance && currentStatus === "APPROVED" && status === "CLEARED") allowed = true;
  // Owner acknowledges rejection and returns to ACTIVE to fix and resubmit
  if (isOwner && currentStatus === "REJECTED" && status === "ACTIVE") allowed = true;
  // SUPER_ADMIN and ADMIN can force any transition.
  // ADMIN is the effective top role in production (no SUPER_ADMIN accounts exist
  // in prod), so it receives the same blanket override to keep UI and API guards
  // consistent — the approve/reject panel is already shown to ADMIN in the UI.
  if (isSuperAdmin(user) || user.role === "ADMIN") allowed = true;

  if (!allowed) {
    res.status(403).json({ error: msg(req, MSG_TRIP_STATUS_TRANSITION_FORBIDDEN) });
    return;
  }

  // Settlement-clearing validation must happen BEFORE we mutate the trip.
  let clearedSettlement:
    | { actualTotalLak: number; advanceAmountLak: number; settlementAmount: number }
    | undefined;
  // Pre-computed multi-currency breakdown for CLEARED transitions.
  // Calculated BEFORE any DB write so that a failure here never leaves the
  // trip in CLEARED status without a matching settlement record.
  let clearedMc: Awaited<ReturnType<typeof calculateTripSettlement>> | undefined;
  if (status === "CLEARED") {
    const spentMap = await spentByTrips([row.trip.id]);
    const actualTotalLak = spentMap.get(row.trip.id) ?? 0;
    // "Advance given" is now the one-time reserve category budget (ເງິນແຮ / V.),
    // not summed advance_cash_records (that disbursement feature was removed).
    const clearedCats = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, row.trip.id));
    const advanceAmountLak = clearedCats
      .filter((c) => isAdvanceCashCategory(c.categoryName))
      .reduce((s, c) => s + c.allocatedAmount * (c.rateSnapshot ?? 1), 0);
    const settlementAmount = actualTotalLak - advanceAmountLak;
    clearedSettlement = { actualTotalLak, advanceAmountLak, settlementAmount };

    const method = paymentMethod?.trim();
    const ref = bankReference?.trim();
    const note = paymentNote?.trim();
    const validMethods = ["CASH", "BANK_TRANSFER", "SALARY_DEDUCTION"];
    // (1) Payment method is always required and must be one of the 3 options.
    if (!method || !validMethods.includes(method)) {
      res.status(400).json({ error: msg(req, MSG_PAYMENT_METHOD_REQUIRED) });
      return;
    }
    // Bank transfer requires a bank reference.
    if (method === "BANK_TRANSFER" && !ref) {
      res.status(400).json({ error: msg(req, MSG_BANK_REFERENCE_REQUIRED) });
      return;
    }
    // Salary deduction requires a note.
    if (method === "SALARY_DEDUCTION" && !note) {
      res.status(400).json({ error: msg(req, MSG_SALARY_DEDUCTION_REMARK_REQUIRED) });
      return;
    }
    // (2) When there is a non-zero balance, a bank reference OR a payment note
    // is required. (3) When the balance is exactly zero, both are optional.
    if (settlementAmount !== 0 && !ref && !note) {
      res
        .status(400)
        .json({ error: msg(req, MSG_BANK_REFERENCE_OR_PAYMENT_REMARK_REQUIRED) });
      return;
    }

    // Compute the full multi-currency breakdown NOW — before any DB writes.
    // If this throws the trip status will not be changed (no partial write).
    clearedMc = await calculateTripSettlement(row.trip.id);
  }

  // When transitioning to SUBMITTED, resolve the approver for this trip
  let resolvedApproverId: number | null | undefined = undefined;
  if (status === "SUBMITTED") {
    const [ownerRow] = await db
      .select({ managerId: usersTable.managerId })
      .from(usersTable)
      .where(eq(usersTable.id, row.trip.ownerId));
    const ownersManagerId = ownerRow?.managerId ?? null;
    if (ownersManagerId != null) {
      resolvedApproverId = ownersManagerId;
    } else {
      // Fallback: any active MANAGER or PRESIDENT
      const [fallback] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(inArray(usersTable.role, ["PRESIDENT", "MANAGER"]), eq(usersTable.status, "ACTIVE")))
        .limit(1);
      resolvedApproverId = fallback?.id ?? null;
    }
  }

  const noteUpdate =
    status === "REJECTED"
      ? { rejectionNote: reason ?? null }
      : { rejectionNote: null };

  const approverUpdate =
    resolvedApproverId !== undefined ? { approverId: resolvedApproverId } : {};

  // Wrap the status update, history insert, and (for CLEARED) settlement
  // writes in a single transaction so that a failure in any step rolls back
  // all of them — no trip can end up in a new status without a matching
  // history entry, and no partial settlement write can occur.
  // The try/catch outside the transaction surfaces a PostgreSQL 23505
  // (unique_violation) as a 409 when two concurrent CLEARED requests race.
  let updated: typeof tripsTable.$inferSelect;
  try {
    [updated] = await db.transaction(async (tx) => {
      const [txUpdated] = await tx
        .update(tripsTable)
        .set({ status, ...noteUpdate, ...approverUpdate })
        .where(eq(tripsTable.id, params.data.tripId))
        .returning();

      await tx.insert(tripStatusHistoryTable).values({
        tripId: txUpdated.id,
        fromStatus: currentStatus,
        toStatus: status,
        changedById: user.id,
        changedByName: user.fullName,
        note: status === "REJECTED" ? (reason ?? null) : null,
      });

      // Auto-create per-diem (ອັດຕາກິນ) expense rows when the trip is activated.
      // Idempotent: participants that already have an auto row are skipped.
      if (currentStatus === "DRAFT" && status === "ACTIVE") {
        await generatePerDiemExpenses(txUpdated.id, tx);
        // Preserve any supporting documents already linked to the pre-trip
        // expenses (e.g. a trip that was previously ACTIVE and reset to DRAFT):
        // capture them BEFORE regeneration deletes the old rows, then re-link
        // by category id (categories are unchanged in a status transition).
        const preservedPreTrip = await capturePreTripAttachments(txUpdated.id, tx);
        await generatePreTripExpenses(txUpdated.id, tx);
        if (preservedPreTrip.length > 0) {
          await linkPreTripAttachments(txUpdated.id, preservedPreTrip, tx);
        }
      }

      // When transitioning to CLEARED, create (or replace) a settlement record.
      // Reuse the figures computed during settlement validation above.
      if (status === "CLEARED" && clearedSettlement && clearedMc) {
        const { actualTotalLak, advanceAmountLak, settlementAmount } = clearedSettlement;
        const settlementFormula = `actualTotalLak(${actualTotalLak}) - advanceAmountLak(${advanceAmountLak})`;
        const resolvedPaymentMethod = paymentMethod!.trim();

        // Use the pre-computed multi-currency breakdown (computed before DB writes,
        // so a failure there never leaves the trip in a partially-written state).
        const mc = clearedMc;
        // Numeric columns are stored as strings; map calculator output → DB columns.
        // scale=2 for amounts, scale=4 for the closing rate.
        const num2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : "0.00");
        // Closing rate = USD obtained per unit of FCY when converting leftover FCY
        // back to USD (IN exchanges). Null when no FCY was returned.
        const closingRate =
          mc.returned_fcy_amount > 0
            ? (mc.returned_fcy_as_usd / mc.returned_fcy_amount).toFixed(4)
            : null;

        await tx
          .delete(tripSettlementsTable)
          .where(eq(tripSettlementsTable.tripId, txUpdated.id));

        await tx.insert(tripSettlementsTable).values({
          tripId: txUpdated.id,
          actualTotalLak,
          advanceAmountLak,
          settlementAmount,
          settlementFormula,
          paymentMethod: resolvedPaymentMethod,
          bankReference: bankReference?.trim() || null,
          paymentNote: paymentNote?.trim() || null,
          settledById: user.id,
          settledAt: new Date(),
          // Multi-currency breakdown (same source as settlement-preview)
          advanceUsd: num2(mc.advance_usd),
          exchangedUsd: num2(mc.exchanged_usd),
          remainingUsd: num2(mc.remaining_usd),
          advanceFcy: num2(mc.advance_fcy),
          spentFcy: num2(mc.spent_fcy),
          remainingFcy: num2(mc.remaining_fcy),
          returnedFcyAsUsd: num2(mc.returned_fcy_as_usd),
          returnedFcy: num2(mc.returned_fcy_amount),
          returnedUsd: num2(mc.total_returned_usd),
          netExpenseUsd: num2(mc.net_expense_usd),
          fcyCode: mc.fcy_code,
          closingRate,
        });
      }

      return [txUpdated];
    });
  } catch (err: unknown) {
    // PostgreSQL unique_violation (23505): two concurrent CLEARED requests raced.
    // The constraint on trip_id ensures only one row wins; surface a clear 409.
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === "23505") {
      res.status(409).json({ error: msg(req, MSG_SETTLEMENT_ALREADY_RECORDED) });
      return;
    }
    throw err;
  }

  // Emit notifications based on the transition
  const tripName = updated.tripName ?? `Trip #${updated.id}`;
  try {
    if (status === "SUBMITTED" || (currentStatus === "REJECTED" && status === "ACTIVE")) {
      // Notify only the assigned approver (set during SUBMITTED transition)
      const notifApproverId = updated.approverId;
      const notifType = status === "SUBMITTED" ? "TRIP_SUBMITTED" : "TRIP_RESUBMITTED";
      const notifTitle =
        status === "SUBMITTED" ? MSG_NOTIF_TRIP_SUBMITTED.lo : MSG_NOTIF_TRIP_RESUBMITTED.lo;
      const notifMessage =
        status === "SUBMITTED"
          ? `${user.fullName} ໄດ້ສົ່ງ "${tripName}" ສໍາລັບການອະນຸມັດ`
          : `${user.fullName} ໄດ້ສົ່ງ "${tripName}" ຄືນຫຼັງຈາກການແກ້ໄຂ`;
      if (notifApproverId != null && notifApproverId !== user.id) {
        await createNotification(notifApproverId, updated.id, notifType, notifTitle, notifMessage);
      }
    } else if (status === "APPROVED" || status === "REJECTED" || status === "CLEARED") {
      // Notify the trip owner
      const ownerId = updated.ownerId;
      if (ownerId && ownerId !== user.id) {
        const notifType =
          status === "APPROVED"
            ? "TRIP_APPROVED"
            : status === "REJECTED"
              ? "TRIP_REJECTED"
              : "TRIP_CLEARED";
        const notifTitle =
          status === "APPROVED"
            ? MSG_NOTIF_TRIP_APPROVED.lo
            : status === "REJECTED"
              ? MSG_NOTIF_TRIP_REJECTED.lo
              : MSG_NOTIF_TRIP_CLEARED.lo;
        const notifMessage =
          status === "APPROVED"
            ? `"${tripName}" ໄດ້ຮັບການອະນຸມັດໂດຍ ${user.fullName}`
            : status === "REJECTED"
              ? `"${tripName}" ຖືກປະຕິເສດໂດຍ ${user.fullName}${reason ? `: ${reason}` : ""}`
              : `"${tripName}" ໄດ້ຮັບການຈ່າຍເງິນໂດຍ ${user.fullName}`;
        await createNotification(ownerId, updated.id, notifType, notifTitle, notifMessage);
      }
    }
  } catch (err) {
    req.log.error({ err }, "Failed to create notification(s) for status transition");
  }

  // Notify all SSE subscribers (other browsers watching this trip) about the change.
  tripEvents.notifyStatusChange(updated.id);

  const categories = await db
    .select()
    .from(budgetCategoriesTable)
    .where(eq(budgetCategoriesTable.tripId, updated.id))
    .orderBy(asc(budgetCategoriesTable.id));
  const spentMap = await spentByCategories(updated.id);
  const updatedRates = updated.exchangeRates ?? [];
  const serializedCategories = categories.map((c) =>
    serializeCategory(c, spentMap.get(c.id) ?? 0, updatedRates),
  );
  const totalBudget = serializedCategories.reduce((s, c) => s + c.allocatedAmountLak, 0);
  const tripSpent = await spentByTrips([updated.id]);

  res.json(
    GetTripResponse.parse(
      buildTripDetail(
        updated,
        row.ownerName,
        totalBudget,
        tripSpent.get(updated.id) ?? 0,
        serializedCategories,
      ),
    ),
  );
});

router.delete("/trips/:tripId", requireAuth, async (req, res): Promise<void> => {
  const params = DeleteTripParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const row = await loadTripWithOwner(params.data.tripId);
  if (!row) {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
    return;
  }
  const user = req.appUser!;
  const deleteRole = await getTripRole(row.trip.id, user.id);
  const ownerCanDelete =
    canDeleteTrip(deleteRole) &&
    ["DRAFT", "ACTIVE"].includes(row.trip.status);
  const adminCanDelete = isAdmin(user);
  if (!ownerCanDelete && !adminCanDelete) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const now = new Date();
  await db
    .update(tripsTable)
    .set({ deletedAt: now, deletedById: user.id })
    .where(eq(tripsTable.id, params.data.tripId));

  await db
    .update(dailyExpensesTable)
    .set({ deletedAt: now, deletedById: user.id })
    .where(
      and(
        eq(dailyExpensesTable.tripId, params.data.tripId),
        isNull(dailyExpensesTable.deletedAt),
      ),
    );

  res.json({ message: "Trip deleted successfully" });
});

router.get(
  "/trips/:tripId/timeline",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetTripTimelineParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    const user = req.appUser!;
    const timelineRole = await getTripRole(row.trip.id, user.id);
    if (timelineRole === null && user.id !== row.trip.ownerId && !canSeeAllTrips(user)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const days = await buildTimeline(row.trip);
    res.json(GetTripTimelineResponse.parse(days));
  },
);

async function buildTimeline(trip: Trip) {
  const [expenses, budgetMap] = await Promise.all([
    db
      .select({
        expense: dailyExpensesTable,
        categoryName: budgetCategoriesTable.categoryName,
      })
      .from(dailyExpensesTable)
      .leftJoin(
        budgetCategoriesTable,
        eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id),
      )
      .where(and(eq(dailyExpensesTable.tripId, trip.id), isNull(dailyExpensesTable.deletedAt)))
      .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id)),
    budgetByTrips([trip.id]),
  ]);

  const attMap = await attachmentsByExpenses(
    expenses.map((e) => e.expense.id),
  );

  const startMs = new Date(`${trip.startDate}T00:00:00Z`).getTime();
  const endMs = new Date(`${trip.endDate}T00:00:00Z`).getTime();
  const tripDays = Math.max(
    Math.floor((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1,
    1,
  );
  const totalBudget = budgetMap.get(trip.id) ?? 0;
  const dailyBudget = totalBudget / tripDays;

  const dayMap = new Map<
    string,
    { dayNumber: number; date: string; totalLak: number; dailyBudget: number; expenses: ReturnType<typeof serializeExpense>[] }
  >();

  const timelineNameById = participantNamesByUserId(trip.participants);
  for (const { expense, categoryName } of expenses) {
    const serialized = serializeExpense(
      expense,
      trip.startDate,
      trip.endDate,
      categoryName ?? null,
      attMap.get(expense.id) ?? [],
      timelineNameById,
    );
    // Auto-generated pre-travel rows are stored with expenseDate =
    // trip.startDate, so dayNumberFor maps them to Day 1. But they are prepaid
    // before the trip starts, not Day 1 spending, so reclassify them into the
    // pre-trip group (dayNumber 0) for display only — the stored expenseDate is
    // left untouched. The classification rule is shared with the report
    // exports via isPreTripGroupExpense (single source of truth).
    if (
      isPreTripGroupExpense(
        { isAutoGenerated: serialized.isAutoGenerated, remark: expense.remark },
        categoryName,
      )
    ) {
      serialized.dayNumber = 0;
    }
    // Pre-trip expenses (dayNumber === 0) share a single "pre-trip" group.
    // In-trip expenses are keyed by date so each calendar day gets its own group.
    const key = serialized.dayNumber === 0 ? "pre-trip" : expense.expenseDate;
    if (!dayMap.has(key)) {
      dayMap.set(key, {
        dayNumber: serialized.dayNumber,
        // For the pre-trip group use the first (earliest) expense date encountered.
        // Expenses are sorted expenseDate ASC so this will always be the earliest.
        date: expense.expenseDate,
        totalLak: 0,
        dailyBudget: serialized.dayNumber === 0 ? 0 : dailyBudget,
        expenses: [],
      });
    }
    const day = dayMap.get(key)!;
    day.totalLak += serialized.amountLak;
    day.expenses.push(serialized);
  }

  return Array.from(dayMap.values()).sort((a, b) => a.dayNumber - b.dayNumber);
}

type SplitDetailEntry = { userId: number | null; userName: string; allocatedRate: number; allocatedAmountLak: number };

function buildAccommodationByUser(
  days: { expenses: ReturnType<typeof serializeExpense>[] }[],
): { userId: number | null; userName: string; totalAllocatedAmountLak: number }[] {
  const map = new Map<string, { userId: number | null; userName: string; total: number }>();
  for (const day of days) {
    for (const expense of day.expenses) {
      const details = expense.splitDetails as SplitDetailEntry[] | null;
      if (!details || details.length === 0) continue;
      for (const entry of details) {
        const key = entry.userId != null ? `u:${entry.userId}` : `n:${entry.userName}`;
        const existing = map.get(key);
        if (existing) {
          existing.total += entry.allocatedAmountLak;
        } else {
          map.set(key, { userId: entry.userId, userName: entry.userName, total: entry.allocatedAmountLak });
        }
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => a.userName.localeCompare(b.userName))
    .map(({ userId, userName, total }) => ({ userId, userName, totalAllocatedAmountLak: Math.round(total * 100) / 100 }));
}

router.get(
  "/trips/:tripId/summary",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetTripSummaryParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    const user = req.appUser!;
    const summaryRole = await getTripRole(row.trip.id, user.id);
    if (summaryRole === null && user.id !== row.trip.ownerId && !canSeeAllTrips(user)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const categories = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, row.trip.id))
      .orderBy(asc(budgetCategoriesTable.id));
    const spentMap = await spentByCategories(row.trip.id);
    const summaryRates = row.trip.exchangeRates ?? [];
    const serializedCategories = categories.map((c) =>
      serializeCategory(c, spentMap.get(c.id) ?? 0, summaryRates),
    );

    const totalBudget = serializedCategories.reduce(
      (s, c) => s + c.allocatedAmountLak,
      0,
    );
    const tripSpent = await spentByTrips([row.trip.id]);
    const totalSpent = tripSpent.get(row.trip.id) ?? 0;
    const balance = totalBudget - totalSpent;
    const balanceType =
      balance > 0 ? "REFUND" : balance < 0 ? "REIMBURSE" : "BALANCED";

    const days = await buildTimeline(row.trip);

    // Load settlement record.
    const [settlementRow] = await db
      .select()
      .from(tripSettlementsTable)
      .where(eq(tripSettlementsTable.tripId, row.trip.id))
      .limit(1);

    // Single auto-derived reserve remaining figure (reserve budget − reserve
    // actual spent), computed only from the reserve category(ies).
    const reserveRemaining = computeReserveRemaining(serializedCategories);

    // "Advance given" is now the one-time reserve category budget (ເງິນແຮ / V.),
    // not summed advance_cash_records (that disbursement feature was removed).
    const advanceAmountLak = reserveRemaining ? reserveRemaining.budgetLak : 0;
    const settlementAmount = totalSpent - advanceAmountLak;
    const settlementDirection =
      settlementAmount > 0 ? "REIMBURSE" : settlementAmount < 0 ? "RETURN" : "SETTLED";

    const budgetSummaryInputs = serializedCategories.map((c) => ({
      categoryName: c.categoryName,
      allocatedLak: c.allocatedAmountLak,
      actualLak: c.spentAmount,
    }));
    const budgetSummary = computeBudgetSummary(budgetSummaryInputs);

    // Build perDiemSummary
    const perDiemRows = await db
      .select()
      .from(perDiemRecordsTable)
      .where(eq(perDiemRecordsTable.tripId, row.trip.id))
      .orderBy(asc(perDiemRecordsTable.userId), asc(perDiemRecordsTable.expenseDate));

    const pdUserMap = new Map<string, { userId: number | null; userName: string; totalLak: number }>();
    for (const r of perDiemRows) {
      const key = String(r.userId ?? `anon_${r.userName}`);
      if (!pdUserMap.has(key)) {
        pdUserMap.set(key, { userId: r.userId, userName: r.userName, totalLak: 0 });
      }
      pdUserMap.get(key)!.totalLak += r.amountLak;
    }
    const perDiemByUser = Array.from(pdUserMap.values());
    const perDiemTotalLak = perDiemByUser.reduce((s, u) => s + u.totalLak, 0);
    const perDiemSummary = {
      enabled: row.trip.perDiemEnabled,
      totalLak: perDiemTotalLak,
      byUser: perDiemByUser,
    };

    // Build noBillSummary
    const noBillExpenses = await db
      .select()
      .from(dailyExpensesTable)
      .where(and(eq(dailyExpensesTable.tripId, row.trip.id), eq(dailyExpensesTable.isNoBill, true), isNull(dailyExpensesTable.deletedAt)))
      .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id));

    const noBillTotalLak = noBillExpenses.reduce((s, e) => s + toFiniteNumber(e.amountLak), 0);
    const limitLak = row.trip.noBillLimitLak ?? null;
    const noBillSummary = {
      count: noBillExpenses.length,
      totalAmountLak: noBillTotalLak,
      limitLak,
      isOverLimit: limitLak != null ? noBillTotalLak > limitLak : false,
      expenses: noBillExpenses.map((e) => ({
        id: e.id,
        description: e.description,
        amountLak: toFiniteNumber(e.amountLak),
        amountPaid: toFiniteNumber(e.amountPaid),
        currency: e.currency,
        expenseDate: e.expenseDate,
        remark: e.remark ?? null,
        recordedBy: e.recordedBy ?? null,
      })),
    };

    // Build accommodationByUser from split_details across all expenses
    const accommodationByUser = buildAccommodationByUser(days);

    res.json(
      GetTripSummaryResponse.parse({
        tripId: row.trip.id,
        tripName: row.trip.tripName,
        ownerName: row.ownerName,
        baseCurrency: row.trip.baseCurrency,
        totalBudget,
        totalSpent,
        balance: Math.abs(balance),
        balanceType,
        advanceAmountLak,
        settlementAmount,
        settlementDirection,
        settlement: settlementRow ? TripSettlementRecord.parse(settlementRow) : null,
        totalSpentLak: totalSpent,
        reserveRemaining,
        categories: serializedCategories,
        days,
        budgetSummary,
        noBillSummary,
        perDiemSummary,
        accommodationByUser,
      }),
    );
  },
);

// ── Trip Settlement ──────────────────────────────────────────────────────────

router.get(
  "/trips/:tripId/settlement",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetTripSettlementParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    const user = req.appUser!;
    const isOwner = row.trip.ownerId === user.id;
    const isFinanceOrAbove =
      user.role === "FINANCE" ||
      user.role === "ADMIN" ||
      user.role === "SUPER_ADMIN";
    if (!isOwner && !isFinanceOrAbove) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const [settlement] = await db
      .select()
      .from(tripSettlementsTable)
      .where(eq(tripSettlementsTable.tripId, params.data.tripId))
      .limit(1);

    if (!settlement) {
      res.status(404).json({ error: msg(req, MSG_SETTLEMENT_NOT_FOUND) });
      return;
    }

    res.json(GetTripSettlementResponse.parse(settlement));
  },
);

// ── Trip Status History ──────────────────────────────────────────────────────

router.get(
  "/trips/:tripId/history",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetTripParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    const user = req.appUser!;
    const isOwner = row.trip.ownerId === user.id;
    const canView =
      isOwner ||
      user.role === "MANAGER" ||
      user.role === "PRESIDENT" ||
      user.role === "FINANCE" ||
      user.role === "ADMIN" ||
      user.role === "SUPER_ADMIN";
    if (!canView) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const history = await db
      .select()
      .from(tripStatusHistoryTable)
      .where(eq(tripStatusHistoryTable.tripId, params.data.tripId))
      .orderBy(asc(tripStatusHistoryTable.createdAt));
    res.json(history);
  },
);

// ── Trip Status History SSE ───────────────────────────────────────────────────
// Pushes a "status-change" event to all connected browsers whenever the trip
// transitions to a new status.  Clients use this to refetch history instantly
// instead of waiting for the 10-second poll.

router.get(
  "/trips/:tripId/history/stream",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetTripParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    const user = req.appUser!;
    const isOwner = row.trip.ownerId === user.id;
    const canView =
      isOwner ||
      user.role === "MANAGER" ||
      user.role === "PRESIDENT" ||
      user.role === "FINANCE" ||
      user.role === "ADMIN" ||
      user.role === "SUPER_ADMIN";
    if (!canView) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const tripId = params.data.tripId;

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const notify = () => {
      res.write(`event: status-change\ndata: ${JSON.stringify({ tripId })}\n\n`);
    };

    tripEvents.onStatusChange(tripId, notify);

    const heartbeat = setInterval(() => {
      res.write(":ping\n\n");
    }, 25_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      tripEvents.offStatusChange(tripId, notify);
    };

    req.on("close", cleanup);
  },
);

// ── Exchange Log Routes ──────────────────────────────────────────────────────

const EXCHANGE_LOG_MUTABLE_STATUSES = ["ACTIVE", "DRAFT"] as const;
const LOCKED_TRIP_STATUSES = ["SUBMITTED", "APPROVED", "CLEARED"] as const;

router.get(
  "/trips/:tripId/exchange-logs",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ListExchangeLogsParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) { res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) }); return; }
    const user = req.appUser!;
    if (row.trip.ownerId !== user.id && user.role !== "MANAGER" && !canSeeAllTrips(user)) {
      res.status(403).json({ error: "Forbidden" }); return;
    }
    const logs = await db
      .select()
      .from(exchangeLogsTable)
      .where(eq(exchangeLogsTable.tripId, params.data.tripId))
      .orderBy(desc(exchangeLogsTable.exchangeDate), desc(exchangeLogsTable.id));

    // Summary grouped by toCurrency
    const summaryMap = new Map<string, { totalToAmount: number; totalFromAmount: number; transactionCount: number }>();
    for (const log of logs) {
      const existing = summaryMap.get(log.toCurrency);
      if (existing) {
        existing.totalToAmount += log.toAmount;
        existing.totalFromAmount += log.fromAmount;
        existing.transactionCount += 1;
      } else {
        summaryMap.set(log.toCurrency, { totalToAmount: log.toAmount, totalFromAmount: log.fromAmount, transactionCount: 1 });
      }
    }
    const summary = Array.from(summaryMap.entries()).map(([toCurrency, stats]) => ({ toCurrency, ...stats }));

    res.json(ListExchangeLogsResponse.parse({ logs, summary }));
  },
);

router.post(
  "/trips/:tripId/exchange-logs",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = CreateExchangeLogParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const body = CreateExchangeLogBody.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: body.error.message }); return; }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) { res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) }); return; }
    const user = req.appUser!;
    if (row.trip.ownerId !== user.id && !canManageAllTrips(user)) {
      res.status(403).json({ error: msg(req, MSG_TRIP_OWNER_ONLY) }); return;
    }
    // POST requires ACTIVE trip status; only SUPER_ADMIN may bypass the lock
    if (row.trip.status !== "ACTIVE" && !isSuperAdmin(user)) {
      res.status(400).json({ error: msg(req, MSG_TRIP_MUST_BE_ACTIVE_FOR_EXCHANGE) }); return;
    }
    // from ≠ to currency
    if (body.data.fromCurrency === body.data.toCurrency) {
      res.status(400).json({ error: msg(req, MSG_EXCHANGE_SAME_CURRENCY) }); return;
    }
    // ±2% cross-check: |toAmount - fromAmount × exchangeRate| / (fromAmount × exchangeRate) ≤ 0.02
    const expected = body.data.fromAmount * body.data.exchangeRate;
    if (expected > 0) {
      const deviation = Math.abs(body.data.toAmount - expected) / expected;
      if (deviation > 0.02) {
        res.status(400).json({ error: msg(req, MSG_EXCHANGE_AMOUNT_OUT_OF_RANGE) }); return;
      }
    }
    const exchangeDateStr = (body.data.exchangeDate instanceof Date ? body.data.exchangeDate.toISOString() : body.data.exchangeDate).split("T")[0];
    const [created] = await db
      .insert(exchangeLogsTable)
      .values({
        tripId: params.data.tripId,
        direction: body.data.direction ?? "OUT",
        exchangeDate: exchangeDateStr,
        fromCurrency: body.data.fromCurrency,
        fromAmount: body.data.fromAmount,
        toCurrency: body.data.toCurrency,
        toAmount: body.data.toAmount,
        exchangeRate: body.data.exchangeRate,
        receiptUrl: body.data.receiptUrl ?? null,
        notes: body.data.notes ?? null,
      })
      .returning();
    res.status(201).json(created);
  },
);

router.patch(
  "/trips/:tripId/exchange-logs/:logId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = UpdateExchangeLogParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const body = UpdateExchangeLogBody.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: body.error.message }); return; }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) { res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) }); return; }
    const user = req.appUser!;
    if (row.trip.ownerId !== user.id && !canManageAllTrips(user)) {
      res.status(403).json({ error: msg(req, MSG_TRIP_OWNER_ONLY) }); return;
    }
    if (!EXCHANGE_LOG_MUTABLE_STATUSES.includes(row.trip.status as typeof EXCHANGE_LOG_MUTABLE_STATUSES[number]) && !isSuperAdmin(user)) {
      res.status(400).json({ error: msg(req, MSG_TRIP_MUST_BE_ACTIVE_OR_DRAFT_TO_EDIT) }); return;
    }
    // Fetch existing log to merge for cross-checks
    const [existing] = await db
      .select()
      .from(exchangeLogsTable)
      .where(and(eq(exchangeLogsTable.id, params.data.logId), eq(exchangeLogsTable.tripId, params.data.tripId)))
      .limit(1);
    if (!existing) { res.status(404).json({ error: msg(req, MSG_LINE_ITEM_NOT_FOUND) }); return; }

    const mergedFrom = body.data.fromCurrency ?? existing.fromCurrency;
    const mergedTo = body.data.toCurrency ?? existing.toCurrency;
    const mergedFromAmount = body.data.fromAmount ?? existing.fromAmount;
    const mergedToAmount = body.data.toAmount ?? existing.toAmount;
    const mergedRate = body.data.exchangeRate ?? existing.exchangeRate;

    if (mergedFrom === mergedTo) {
      res.status(400).json({ error: msg(req, MSG_EXCHANGE_SAME_CURRENCY) }); return;
    }
    const expected = mergedFromAmount * mergedRate;
    if (expected > 0) {
      const deviation = Math.abs(mergedToAmount - expected) / expected;
      if (deviation > 0.02) {
        res.status(400).json({ error: msg(req, MSG_EXCHANGE_AMOUNT_OUT_OF_RANGE) }); return;
      }
    }

    const updateValues: Record<string, unknown> = {};
    if (body.data.exchangeDate !== undefined) {
      updateValues.exchangeDate = (body.data.exchangeDate instanceof Date ? body.data.exchangeDate.toISOString() : body.data.exchangeDate).split("T")[0];
    }
    if (body.data.direction !== undefined) updateValues.direction = body.data.direction;
    if (body.data.fromCurrency !== undefined) updateValues.fromCurrency = body.data.fromCurrency;
    if (body.data.fromAmount !== undefined) updateValues.fromAmount = body.data.fromAmount;
    if (body.data.toCurrency !== undefined) updateValues.toCurrency = body.data.toCurrency;
    if (body.data.toAmount !== undefined) updateValues.toAmount = body.data.toAmount;
    if (body.data.exchangeRate !== undefined) updateValues.exchangeRate = body.data.exchangeRate;
    if (body.data.receiptUrl !== undefined) updateValues.receiptUrl = body.data.receiptUrl;
    if (body.data.notes !== undefined) updateValues.notes = body.data.notes;

    if (Object.keys(updateValues).length === 0) {
      res.json(existing); return;
    }

    const [updated] = await db
      .update(exchangeLogsTable)
      .set(updateValues)
      .where(and(eq(exchangeLogsTable.id, params.data.logId), eq(exchangeLogsTable.tripId, params.data.tripId)))
      .returning();
    res.json(updated);
  },
);

router.delete(
  "/trips/:tripId/exchange-logs/:logId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = DeleteExchangeLogParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) { res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) }); return; }
    const user = req.appUser!;
    if (row.trip.ownerId !== user.id && !canManageAllTrips(user)) {
      res.status(403).json({ error: msg(req, MSG_TRIP_OWNER_ONLY) }); return;
    }
    if (!EXCHANGE_LOG_MUTABLE_STATUSES.includes(row.trip.status as typeof EXCHANGE_LOG_MUTABLE_STATUSES[number]) && !isSuperAdmin(user)) {
      res.status(400).json({ error: msg(req, MSG_TRIP_MUST_BE_ACTIVE_OR_DRAFT_TO_DELETE) }); return;
    }
    const [deleted] = await db
      .delete(exchangeLogsTable)
      .where(and(eq(exchangeLogsTable.id, params.data.logId), eq(exchangeLogsTable.tripId, params.data.tripId)))
      .returning({ id: exchangeLogsTable.id });
    if (!deleted) { res.status(404).json({ error: msg(req, MSG_LINE_ITEM_NOT_FOUND) }); return; }
    res.status(204).send();
  },
);

router.get(
  "/trips/:tripId/settlement-preview",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ListExchangeLogsParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) { res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) }); return; }
    const user = req.appUser!;
    const role = await getTripRole(params.data.tripId, user.id);
    if (!role && !canSeeAllTrips(user)) {
      res.status(403).json({ error: "Forbidden" }); return;
    }
    const [settlement, ledger] = await Promise.all([
      calculateTripSettlement(params.data.tripId),
      buildTripLedger(params.data.tripId),
    ]);
    res.json({ settlement, ledger });
  },
);

router.post(
  "/trips/:tripId/save-as-template",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = req.appUser!;
    if (!isAdmin(user)) {
      res.status(403).json({ error: "Forbidden: ADMIN or SUPER_ADMIN required" });
      return;
    }

    const params = SaveAsTemplateParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const body = SaveAsTemplateBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }

    const categories = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, params.data.tripId))
      .orderBy(asc(budgetCategoriesTable.id));

    if (categories.length === 0) {
      res.status(400).json({ error: "Trip must have at least one budget category to save as template" });
      return;
    }

    const templateCategories = categories.map((c) => ({
      categoryName: c.categoryName,
      allocatedAmount: c.allocatedAmount,
    }));

    const [created] = await db
      .insert(tripTemplatesTable)
      .values({
        name: body.data.name,
        description: body.data.description ?? null,
        baseCurrency: body.data.baseCurrency ?? row.trip.baseCurrency,
        categories: templateCategories,
      })
      .returning();

    res.status(201).json(
      SaveAsTemplateResponse.parse({
        id: String(created.id),
        name: created.name,
        description: created.description,
        baseCurrency: created.baseCurrency,
        categories: (created.categories ?? []) as { categoryName: string; allocatedAmount: number }[],
      }),
    );
  },
);

// ── Export Routes ─────────────────────────────────────────────────────────────

async function canExportTrip(
  user: User,
  tripId: number,
  trip: { ownerId: number },
): Promise<boolean> {
  const role = user.role;
  if (
    trip.ownerId === user.id ||
    role === "MANAGER" ||
    role === "PRESIDENT" ||
    role === "FINANCE" ||
    role === "ADMIN" ||
    role === "SUPER_ADMIN"
  ) {
    return true;
  }
  // Any collaborator on the trip — including VIEWER — may download the
  // Excel/PDF reports: sharing a plan read-only is meant to include reading
  // the exported documents.
  return (await getTripRole(tripId, user.id)) !== null;
}

router.get(
  "/trips/:tripId/export/pdf",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetTripParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    if (!(await canExportTrip(req.appUser!, params.data.tripId, row.trip))) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    try {
      const { buildTripPdf } = await import("../lib/reportPdf.js");
      const pdfBytes = await buildTripPdf(params.data.tripId);
      const safeName = row.trip.tripName.replace(/[^a-zA-Z0-9_-]/g, "_").substring(0, 50);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="trip_${params.data.tripId}_${safeName}.pdf"`,
      );
      res.end(Buffer.from(pdfBytes));
    } catch (err) {
      req.log.error({ err }, "PDF export failed");
      res.status(500).json({ error: "Failed to generate PDF" });
    }
  },
);

router.get(
  "/trips/:tripId/export/excel",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetTripParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const row = await loadTripWithOwner(params.data.tripId);
    if (!row) {
      res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
      return;
    }
    if (!(await canExportTrip(req.appUser!, params.data.tripId, row.trip))) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    try {
      const { buildTripExcel } = await import("../lib/reportExcel.js");
      const excelBuffer = await buildTripExcel(params.data.tripId);
      const safeName = row.trip.tripName.replace(/[^a-zA-Z0-9_-]/g, "_").substring(0, 50);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="trip_${params.data.tripId}_${safeName}.xlsx"`,
      );
      res.end(excelBuffer);
    } catch (err) {
      req.log.error({ err }, "Excel export failed");
      res.status(500).json({ error: "Failed to generate Excel file" });
    }
  },
);

// ── Collaborator CRUD ────────────────────────────────────────────────────────

router.get("/trips/:tripId/collaborators", requireAuth, async (req, res): Promise<void> => {
  const tripId = parseInt(req.params.tripId as string);
  if (isNaN(tripId)) { res.status(400).json({ error: "Invalid tripId" }); return; }
  const user = req.appUser!;
  const myRole = await getTripRole(tripId, user.id);
  if (myRole === null && !canSeeAllTrips(user)) { res.status(403).json({ error: "Forbidden" }); return; }
  const list = await getCollaboratorList(tripId);
  res.json(list.map((c) => ({
    userId: c.userId,
    userName: c.userName,
    email: c.email ?? null,
    avatarUrl: c.avatarUrl ?? null,
    role: c.role,
    invitedBy: c.invitedBy ?? null,
    joinedAt: c.joinedAt,
  })));
});

router.post("/trips/:tripId/collaborators", requireAuth, async (req, res): Promise<void> => {
  const tripId = parseInt(req.params.tripId as string);
  if (isNaN(tripId)) { res.status(400).json({ error: "Invalid tripId" }); return; }
  const user = req.appUser!;
  const myRole = await getTripRole(tripId, user.id);
  if (!canInviteCollaborator(myRole)) { res.status(403).json({ error: msg(req, MSG_MUST_BE_OWNER) }); return; }
  const { userId, role } = req.body as { userId: number; role: string };
  if (!userId || !["EDITOR", "VIEWER"].includes(role)) {
    res.status(400).json({ error: msg(req, MSG_COLLABORATOR_PARAMS_REQUIRED) }); return;
  }
  const [targetUser] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId));
  if (!targetUser) { res.status(404).json({ error: msg(req, MSG_USER_NOT_FOUND) }); return; }
  const existingRole = await getTripRole(tripId, userId);
  if (existingRole !== null) { res.status(409).json({ error: msg(req, MSG_COLLABORATOR_ALREADY_EXISTS) }); return; }
  await db
    .insert(tripCollaboratorsTable)
    .values({ tripId, userId, role, invitedBy: user.id });
  const list = await getCollaboratorList(tripId);
  const newCollab = list.find((c) => c.userId === userId)!;
  res.status(201).json({
    collaborator: {
      userId: newCollab.userId,
      userName: newCollab.userName,
      role: newCollab.role,
      joinedAt: newCollab.joinedAt,
    },
  });
});

router.patch("/trips/:tripId/collaborators/:userId", requireAuth, async (req, res): Promise<void> => {
  const tripId = parseInt(req.params.tripId as string);
  const targetUserId = parseInt(req.params.userId as string);
  if (isNaN(tripId) || isNaN(targetUserId)) { res.status(400).json({ error: "Invalid params" }); return; }
  const user = req.appUser!;
  const myRole = await getTripRole(tripId, user.id);
  if (!canInviteCollaborator(myRole)) { res.status(403).json({ error: "Forbidden" }); return; }
  const { role } = req.body as { role: string };
  if (!["EDITOR", "VIEWER"].includes(role)) { res.status(400).json({ error: msg(req, MSG_COLLABORATOR_ROLE_INVALID) }); return; }
  const targetRole = await getTripRole(tripId, targetUserId);
  if (targetRole === "OWNER") { res.status(400).json({ error: msg(req, MSG_CANNOT_CHANGE_OWNER_ROLE) }); return; }
  if (targetRole === null) { res.status(404).json({ error: msg(req, MSG_COLLABORATOR_NOT_FOUND) }); return; }
  await db
    .update(tripCollaboratorsTable)
    .set({ role })
    .where(and(eq(tripCollaboratorsTable.tripId, tripId), eq(tripCollaboratorsTable.userId, targetUserId)));
  res.json({ userId: targetUserId, role });
});

router.delete("/trips/:tripId/collaborators/:userId", requireAuth, async (req, res): Promise<void> => {
  const tripId = parseInt(req.params.tripId as string);
  const targetUserId = parseInt(req.params.userId as string);
  if (isNaN(tripId) || isNaN(targetUserId)) { res.status(400).json({ error: "Invalid params" }); return; }
  const user = req.appUser!;
  const myRole = await getTripRole(tripId, user.id);
  if (!canInviteCollaborator(myRole)) { res.status(403).json({ error: "Forbidden" }); return; }
  if (targetUserId === user.id) { res.status(400).json({ error: msg(req, MSG_CANNOT_REMOVE_SELF_AS_OWNER) }); return; }
  const targetRole = await getTripRole(tripId, targetUserId);
  if (targetRole === "OWNER") { res.status(400).json({ error: msg(req, MSG_CANNOT_REMOVE_OWNER) }); return; }
  await db
    .delete(tripCollaboratorsTable)
    .where(and(eq(tripCollaboratorsTable.tripId, tripId), eq(tripCollaboratorsTable.userId, targetUserId)));
  res.sendStatus(204);
});

export default router;
