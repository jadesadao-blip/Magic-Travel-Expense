import {
  Router,
  type IRouter,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  db,
  tripsTable,
  tripCollaboratorsTable,
  activitiesTable,
  dailyExpensesTable,
  attachmentsTable,
  usersTable,
  externalExchangesTable,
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
  CreateExternalExchangeParams,
  CreateExternalExchangeBody,
  CreateExternalExchangeResponse,
  UpdateExternalExchangeParams,
  UpdateExternalExchangeBody,
  DeleteExternalExchangeParams,
  RemapExternalCurrencyParams,
  RemapExternalCurrencyBody,
  ExternalShareParams,
  ExternalShareUserParams,
  AddExternalShareBody,
  UpdateExternalShareBody,
  ListExternalSharesResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { isExternalUser, EXTERNAL_DEPT } from "../constants/external";
import {
  getTripRole,
  canEditExpenses,
  roleToPermission,
  permissionToRole,
  type TripRole,
} from "../lib/tripPermissions";
import { generateTripCode } from "../lib/tripCode";
import { toDateOnly } from "../lib/dates";
import { rejectPlaceholderForeignRate } from "../lib/foreignRate";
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

type ExchangeRow = typeof externalExchangesTable.$inferSelect;

/**
 * Merge the trip's configured rates with rates derived from actual cash
 * exchanges (LAK per 1 unit). Exchanges are replayed oldest-first with a live
 * rate map so chains work (USD→SGD, then SGD→MYR): each exchange converts the
 * given side to kip at the current effective rate of the from-currency, and
 * the to-currency's rate becomes the volume-weighted average
 * sum(givenLak)/sum(received) across all exchanges into it. A derived rate
 * REPLACES any configured rate for that currency — spend in an exchanged
 * currency must count at the rate the traveller actually got, never a stale
 * configured one. Exchanges whose from-currency has no usable rate are skipped
 * (their to-currency simply gains no derived rate).
 */
function computeEffectiveRates(
  configured: ExchangeRate[],
  exchanges: ExchangeRow[],
): ExchangeRate[] {
  const map = new Map<string, number>();
  for (const r of configured) {
    if (Number.isFinite(r.rate) && r.rate > 0) map.set(r.currency, r.rate);
  }
  const sums = new Map<string, { givenLak: number; received: number }>();
  const ordered = [...exchanges].sort((a, b) => a.id - b.id);
  for (const x of ordered) {
    const given = toFiniteNumber(x.amountGiven);
    const received = toFiniteNumber(x.amountReceived);
    if (!(given > 0) || !(received > 0)) continue;
    const fromRate = x.fromCurrency === "LAK" ? 1 : map.get(x.fromCurrency);
    if (fromRate == null || fromRate <= 0) continue;
    if (x.toCurrency === "LAK") continue; // kip needs no rate entry
    const s = sums.get(x.toCurrency) ?? { givenLak: 0, received: 0 };
    s.givenLak += given * fromRate;
    s.received += received;
    sums.set(x.toCurrency, s);
    map.set(x.toCurrency, s.givenLak / s.received);
  }
  return Array.from(map.entries()).map(([currency, rate]) => ({
    currency,
    rate,
  }));
}

/**
 * Currencies that would lose their usable effective rate if the trip's
 * exchange set changed from `before` to `after`, restricted to currencies
 * that still have non-deleted expenses recorded in them. Editing or deleting
 * an exchange that is the only rate source for such a currency would strand
 * those expenses — their kip totals would silently fall back — so callers
 * block the mutation (422) when this returns a non-empty list. Chained losses
 * are covered too: removing USD→THB also kills a THB→VND derived rate, so VND
 * expenses count as stranded.
 */
async function strandedExpenseCurrencies(
  trip: typeof tripsTable.$inferSelect,
  before: ExchangeRow[],
  after: ExchangeRow[],
): Promise<string[]> {
  const configured = (trip.exchangeRates ?? []) as ExchangeRate[];
  const ratesBefore = computeEffectiveRates(configured, before);
  const ratesAfter = computeEffectiveRates(configured, after);
  const usableAfter = new Set(
    ratesAfter.filter((r) => r.rate > 0).map((r) => r.currency),
  );
  const lost = ratesBefore
    .filter((r) => r.rate > 0 && !usableAfter.has(r.currency))
    .map((r) => r.currency)
    .filter((c) => c !== "LAK");
  if (lost.length === 0) return [];
  const rows = await db
    .select({ currency: dailyExpensesTable.currency })
    .from(dailyExpensesTable)
    .where(
      and(
        eq(dailyExpensesTable.tripId, trip.id),
        isNull(dailyExpensesTable.deletedAt),
        inArray(dailyExpensesTable.currency, lost),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.currency).filter(Boolean))).sort() as string[];
}

/** Load a trip's exchanges (oldest first) and compute its effective rates. */
async function effectiveRatesForTrip(
  trip: typeof tripsTable.$inferSelect,
): Promise<ExchangeRate[]> {
  const exchanges = await db
    .select()
    .from(externalExchangesTable)
    .where(eq(externalExchangesTable.tripId, trip.id))
    .orderBy(asc(externalExchangesTable.id));
  return computeEffectiveRates(
    (trip.exchangeRates ?? []) as ExchangeRate[],
    exchanges,
  );
}

/**
 * Per-currency cash on hand: cash brought − amounts exchanged away + amounts
 * received in exchanges − cash (non-credit) spend. Legacy trips that only
 * carry the single derived-LAK totalCash figure are shown as one base-currency
 * bucket (converted back with the configured base rate) so the balance stays
 * in the currency the traveller thinks in. Returns [] when the plan has no
 * cash configured and no exchanges — a balance list of pure negative spend
 * would only confuse.
 */
function computeCashBalances(
  trip: typeof tripsTable.$inferSelect,
  exchanges: ExchangeRow[],
  expenseRows: { paymentMethod: string | null; currency: string | null; amountPaid: unknown }[],
): { currency: string; amount: number }[] {
  const bal = new Map<string, number>();
  const cashAmounts = trip.cashAmounts ?? [];
  if (cashAmounts.length > 0) {
    for (const c of cashAmounts) {
      bal.set(c.currency, (bal.get(c.currency) ?? 0) + toFiniteNumber(c.amount));
    }
  } else if (toFiniteNumber(trip.totalCash) > 0) {
    const configured = (trip.exchangeRates ?? []) as ExchangeRate[];
    const baseRate =
      trip.baseCurrency === "LAK"
        ? 1
        : (configured.find((r) => r.currency === trip.baseCurrency)?.rate ?? 0);
    if (baseRate > 0) {
      bal.set(trip.baseCurrency, toFiniteNumber(trip.totalCash) / baseRate);
    } else {
      bal.set("LAK", toFiniteNumber(trip.totalCash));
    }
  }
  if (bal.size === 0 && exchanges.length === 0) return [];
  for (const x of exchanges) {
    bal.set(
      x.fromCurrency,
      (bal.get(x.fromCurrency) ?? 0) - toFiniteNumber(x.amountGiven),
    );
    bal.set(
      x.toCurrency,
      (bal.get(x.toCurrency) ?? 0) + toFiniteNumber(x.amountReceived),
    );
  }
  for (const e of expenseRows) {
    if ((e.paymentMethod ?? "CASH") === "CREDIT_CARD") continue;
    const cur = e.currency ?? "LAK";
    bal.set(cur, (bal.get(cur) ?? 0) - toFiniteNumber(e.amountPaid));
  }
  return Array.from(bal.entries())
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/** Serialize an exchange row for API output (rate derived, never stored). */
function serializeExchange(x: ExchangeRow): {
  id: number;
  tripId: number;
  fromCurrency: string;
  amountGiven: number;
  toCurrency: string;
  amountReceived: number;
  rate: number;
  createdAt: string;
} {
  const given = toFiniteNumber(x.amountGiven);
  const received = toFiniteNumber(x.amountReceived);
  return {
    id: x.id,
    tripId: x.tripId,
    fromCurrency: x.fromCurrency,
    amountGiven: given,
    toCurrency: x.toCurrency,
    amountReceived: received,
    rate: given > 0 ? received / given : 0,
    createdAt:
      x.createdAt instanceof Date
        ? x.createdAt.toISOString()
        : String(x.createdAt),
  };
}

/**
 * Load an external trip the current user can access — as owner OR as a shared
 * collaborator — and resolve their role. Plan sharing means an external trip is
 * no longer owner-only: any collaborator (external OR employee) may reach it.
 * Returns null when the trip is missing/deleted or the user has no relationship
 * to it. The OWNER fallback covers legacy trips created before the owner
 * collaborator row was seeded on create.
 */
async function loadAccessibleTrip(
  tripId: number,
  userId: number,
  opts?: { adminViewerRole?: string | null },
): Promise<{ trip: typeof tripsTable.$inferSelect; role: TripRole } | null> {
  const [trip] = await db
    .select()
    .from(tripsTable)
    .where(and(eq(tripsTable.id, tripId), isNull(tripsTable.deletedAt)));
  if (!trip) return null;
  let role = await getTripRole(tripId, userId);
  if (role === null && trip.ownerId === userId) role = "OWNER";
  // Read-only oversight: an ADMIN/SUPER_ADMIN with no owner/collaborator
  // relationship may still VIEW an external-owned plan (never edit — VIEWER
  // fails canEditExpenses, and this fallback is opt-in per call site so it never
  // grants access on the mutation routes). Scoped to external-owned trips so it
  // stays "external plan oversight", not blanket admin access to employee trips.
  if (
    role === null &&
    (opts?.adminViewerRole === "ADMIN" || opts?.adminViewerRole === "SUPER_ADMIN")
  ) {
    const [owner] = await db
      .select({ department: usersTable.department })
      .from(usersTable)
      .where(eq(usersTable.id, trip.ownerId));
    if (isExternalUser(owner)) role = "VIEWER";
  }
  if (role === null) return null;
  return { trip, role };
}

/**
 * Resolve edit access to an external trip. Returns the trip when the caller may
 * edit (OWNER/EDITOR). Otherwise writes the appropriate error response — 404
 * when the caller has no access at all (don't leak existence), 403 when they are
 * a VIEW-only collaborator — and returns null.
 */
async function requireTripEditor(
  tripId: number,
  userId: number,
  res: Response,
  notFoundMsg = "Trip not found",
): Promise<typeof tripsTable.$inferSelect | null> {
  const access = await loadAccessibleTrip(tripId, userId);
  if (!access) {
    res.status(404).json({ error: notFoundMsg });
    return null;
  }
  if (!canEditExpenses(access.role)) {
    res.status(403).json({ error: "You have view-only access to this plan" });
    return null;
  }
  return access.trip;
}

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------

/**
 * Derive the LAK-equivalent total of a per-currency cash breakdown using the
 * given rate table (LAK is always 1:1). Returns null with the offending
 * currency when a non-LAK entry has no usable positive rate — the caller must
 * reject the request rather than silently storing a corrupt 1:1 conversion.
 */
function deriveCashTotalLak(
  cashAmounts: { currency: string; amount: number }[],
  exchangeRates: { currency: string; rate: number }[],
): { totalLak: number } | { missingCurrency: string } {
  const rateMap = new Map<string, number>([["LAK", 1]]);
  for (const r of exchangeRates) {
    if (Number.isFinite(r.rate) && r.rate > 0) rateMap.set(r.currency, r.rate);
  }
  let totalLak = 0;
  for (const entry of cashAmounts) {
    const rate = rateMap.get(entry.currency);
    if (rate == null || rate <= 0) return { missingCurrency: entry.currency };
    totalLak += entry.amount * rate;
  }
  return { totalLak };
}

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

    // Reject inverted travel dates outright (mirrors the PATCH guard) so a
    // plan can never be created with an end date before its start date.
    if (toDateOnly(data.endDate) < toDateOnly(data.startDate)) {
      res
        .status(422)
        .json({ error: "End date must be on or after the start date" });
      return;
    }

    const rates = data.exchangeRates ?? [];

    // Per-currency cash breakdown: the server (not the client) derives the
    // stored kip figure from the breakdown so the two can never drift apart.
    // Falls back to the legacy single totalCash figure when no breakdown sent.
    const cashAmounts =
      data.cashAmounts && data.cashAmounts.length > 0 ? data.cashAmounts : null;
    let totalCashLak: number | null = data.totalCash ?? null;
    if (cashAmounts) {
      const derived = deriveCashTotalLak(cashAmounts, rates);
      if ("missingCurrency" in derived) {
        res.status(422).json({
          error: `No exchange rate configured for ${derived.missingCurrency}; add a rate before recording cash in that currency`,
        });
        return;
      }
      totalCashLak = derived.totalLak;
    }

    // Credit-card limit breakdown: same server-derived-total contract as cash.
    const creditCardAmounts =
      data.creditCardAmounts && data.creditCardAmounts.length > 0
        ? data.creditCardAmounts
        : null;
    let totalCreditLak: number | null = null;
    if (creditCardAmounts) {
      const derived = deriveCashTotalLak(creditCardAmounts, rates);
      if ("missingCurrency" in derived) {
        res.status(422).json({
          error: `No exchange rate configured for ${derived.missingCurrency}; add a rate before recording a credit limit in that currency`,
        });
        return;
      }
      totalCreditLak = derived.totalLak;
    }

    const MAX_CODE_RETRIES = 3;

    try {
      let projectCode = data.destination
        ? await generateTripCode(data.destination, new Date(data.startDate))
        : null;

      let trip: { id: number } | undefined;
      for (let attempt = 0; attempt <= MAX_CODE_RETRIES; attempt++) {
        try {
          const [inserted] = await db
            .insert(tripsTable)
            .values({
              ownerId: req.appUser!.id,
              tripName: data.tripName,
              destination: data.destination ?? null,
              projectCode,
              startDate: toDateOnly(data.startDate),
              endDate: toDateOnly(data.endDate),
              baseCurrency: data.baseCurrency ?? "LAK",
              // External trips are immediately active: no draft/approval lifecycle.
              status: "ACTIVE",
              exchangeRates: rates,
              totalCash: totalCashLak,
              cashAmounts,
              creditCardAmounts,
              totalCredit: totalCreditLak,
              // No employee model: no per-diem, no participants.
              perDiemEnabled: false,
              participants: null,
            })
            .returning();
          trip = inserted;
          break;
        } catch (insertErr) {
          const isCollision = (insertErr as { code?: string })?.code === "23505";
          if (isCollision && data.destination && attempt < MAX_CODE_RETRIES) {
            projectCode = await generateTripCode(
              data.destination,
              new Date(data.startDate),
            );
            continue;
          }
          throw insertErr;
        }
      }

      await db
        .insert(tripCollaboratorsTable)
        .values({ tripId: trip!.id, userId: req.appUser!.id, role: "OWNER" })
        .onConflictDoNothing();

      const activityRows = (data.activities ?? [])
        .filter((a) => a.name.trim().length > 0)
        .map((a) => ({
          tripId: trip!.id,
          name: a.name.trim(),
          plannedAmount: a.plannedAmount ?? null,
          dayNumber: a.dayNumber ?? null,
        }));

      if (activityRows.length > 0) {
        await db.insert(activitiesTable).values(activityRows);
      }

      res.json(CreateExternalTripResponse.parse({ id: trip!.id }));
    } catch (err) {
      if ((err as { code?: string })?.code === "23505") {
        res.status(409).json({ error: "A trip with this destination and date already exists" });
        return;
      }
      req.log.error(
        { err, body: req.body, userId: req.appUser?.id },
        "POST /api/external/trips failed",
      );

      res.status(500).json({ error: "Could not create trip. Please try again or contact support if the problem persists." });
    }
  },
);

router.get(
  "/external/trips",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.appUser!.id;

    // Trips the user collaborates on (shared with them), with their role.
    const collabRows = await db
      .select({ tripId: tripCollaboratorsTable.tripId, role: tripCollaboratorsTable.role })
      .from(tripCollaboratorsTable)
      .where(eq(tripCollaboratorsTable.userId, userId));
    const collabRoleMap = new Map<number, TripRole>(
      collabRows.map((r) => [r.tripId, r.role as TripRole]),
    );
    const collabTripIds = collabRows.map((r) => r.tripId);

    // Show only EXTERNAL plans (owner is an external user) that the caller owns
    // OR is shared on. Restricting to external-owned trips keeps an employee's
    // own per-diem trips out of this activities-based list even if they happen
    // to collaborate on them.
    const ownerCond = eq(tripsTable.ownerId, userId);
    const sharedCond =
      collabTripIds.length > 0
        ? inArray(tripsTable.id, collabTripIds)
        : undefined;
    const trips = await db
      .select()
      .from(tripsTable)
      .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
      .where(
        and(
          eq(usersTable.department, EXTERNAL_DEPT),
          isNull(tripsTable.deletedAt),
          sharedCond ? or(ownerCond, sharedCond) : ownerCond,
        ),
      )
      .orderBy(desc(tripsTable.startDate))
      .then((rows) => rows.map((r) => r.trips));

    const tripIds = trips.map((t) => t.id);

    const plannedMap = new Map<number, number>();
    const actualMap = new Map<number, number>();
    const countMap = new Map<number, number>();

    const currencyTotalsMap = new Map<number, { currency: string; amount: number }[]>();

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

      const currencyRows = await db
        .select({
          tripId: dailyExpensesTable.tripId,
          currency: dailyExpensesTable.currency,
          total: sql<number>`coalesce(sum(${dailyExpensesTable.amountPaid}), 0)`,
        })
        .from(dailyExpensesTable)
        .where(
          and(
            inArray(dailyExpensesTable.tripId, tripIds),
            isNull(dailyExpensesTable.deletedAt),
          ),
        )
        .groupBy(dailyExpensesTable.tripId, dailyExpensesTable.currency);
      for (const row of currencyRows) {
        const amount = toFiniteNumber(row.total);
        if (amount <= 0) continue;
        const list = currencyTotalsMap.get(row.tripId) ?? [];
        list.push({ currency: row.currency, amount });
        currencyTotalsMap.set(row.tripId, list);
      }
      for (const [tripId, list] of currencyTotalsMap) {
        list.sort((a, b) => a.currency.localeCompare(b.currency));
        currencyTotalsMap.set(tripId, list);
      }
    }

    res.json(
      ListExternalTripsResponse.parse(
        trips.map((t) => {
          const isOwner = t.ownerId === userId;
          const role: TripRole = isOwner
            ? "OWNER"
            : collabRoleMap.get(t.id) ?? "VIEWER";
          // LAK per 1 unit of the base currency, so the card can show cash /
          // spent / remaining in the trip's own currency (with a ≈ LAK line).
          const rates = (t.exchangeRates ?? []) as { currency: string; rate: number }[];
          const baseRate =
            t.baseCurrency !== "LAK"
              ? toFiniteOrNull(rates.find((r) => r.currency === t.baseCurrency)?.rate)
              : null;
          return {
            id: t.id,
            tripName: t.tripName,
            destination: t.destination,
            startDate: t.startDate,
            endDate: t.endDate,
            baseCurrency: t.baseCurrency,
            plannedTotal: plannedMap.get(t.id) ?? 0,
            actualTotalLak: actualMap.get(t.id) ?? 0,
            totalCash: toFiniteOrNull(t.totalCash),
            cashAmounts: t.cashAmounts ?? null,
            creditCardAmounts: t.creditCardAmounts ?? null,
            totalCredit: toFiniteOrNull(t.totalCredit),
            baseRate,
            expenseCount: countMap.get(t.id) ?? 0,
            currencyTotals: currencyTotalsMap.get(t.id) ?? [],
            permission: roleToPermission(role),
            isOwner,
          };
        }),
      ),
    );
  },
);

router.get(
  "/external/trips/:tripId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetExternalTripParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const access = await loadAccessibleTrip(params.data.tripId, req.appUser!.id, {
      adminViewerRole: req.appUser!.role,
    });
    if (!access) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    const { trip, role } = access;

    // Owner (traveller) identity for the detail header. Loaded separately so a
    // shared viewer still sees who the trip belongs to.
    const [owner] = await db
      .select({ fullName: usersTable.fullName, avatarUrl: usersTable.avatarUrl })
      .from(usersTable)
      .where(eq(usersTable.id, trip.ownerId));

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

    const exchangeRows = await db
      .select()
      .from(externalExchangesTable)
      .where(eq(externalExchangesTable.tripId, trip.id))
      .orderBy(asc(externalExchangesTable.id));
    const effectiveRates = computeEffectiveRates(
      (trip.exchangeRates ?? []) as ExchangeRate[],
      exchangeRows,
    );
    const cashBalances = computeCashBalances(trip, exchangeRows, expenseRows);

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

    // Batch-load the users who recorded each expense so the detail view can
    // show "Recorded by" with an avatar. recordedByUserId is null on older rows.
    const recorderIds = Array.from(
      new Set(
        expenseRows
          .map((e) => e.recordedByUserId)
          .filter((id): id is number => id != null),
      ),
    );
    const recorderMap = new Map<
      number,
      { fullName: string; avatarUrl: string | null }
    >();
    if (recorderIds.length > 0) {
      const recorders = await db
        .select({
          id: usersTable.id,
          fullName: usersTable.fullName,
          avatarUrl: usersTable.avatarUrl,
        })
        .from(usersTable)
        .where(inArray(usersTable.id, recorderIds));
      for (const r of recorders) {
        recorderMap.set(r.id, { fullName: r.fullName, avatarUrl: r.avatarUrl });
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
        dayNumber: e.dayNumber ?? null,
        timeSlot: (e.timeSlot as "morning" | "noon" | "night" | null) ?? null,
        paymentMethod:
          (e.paymentMethod as "CASH" | "CREDIT_CARD" | null) ?? null,
        attachments: attMap.get(e.id) ?? [],
        recordedBy: e.recordedBy ?? null,
        recordedByUser:
          e.recordedByUserId != null
            ? {
                userId: e.recordedByUserId,
                name:
                  recorderMap.get(e.recordedByUserId)?.fullName ??
                  e.recordedBy ??
                  null,
                avatarUrl:
                  recorderMap.get(e.recordedByUserId)?.avatarUrl ?? null,
              }
            : null,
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
        dayNumber: a.dayNumber ?? null,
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

    const currencyTotalsAccum = new Map<string, number>();
    for (const e of expenseRows) {
      const amountPaid = toFiniteNumber(e.amountPaid);
      const currency = e.currency ?? "LAK";
      currencyTotalsAccum.set(currency, (currencyTotalsAccum.get(currency) ?? 0) + amountPaid);
    }
    const currencyTotals = Array.from(currencyTotalsAccum.entries())
      .filter(([, amount]) => amount > 0)
      .map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => a.currency.localeCompare(b.currency));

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
          effectiveRates,
          totalCash: toFiniteOrNull(trip.totalCash),
          cashAmounts: trip.cashAmounts ?? null,
          creditCardAmounts: trip.creditCardAmounts ?? null,
          totalCredit: toFiniteOrNull(trip.totalCredit),
          ownerId: trip.ownerId,
          ownerName: owner?.fullName ?? "",
          ownerAvatarUrl: owner?.avatarUrl ?? null,
          permission: roleToPermission(role),
          isOwner: trip.ownerId === req.appUser!.id,
        },
        activities: activitiesOut,
        expenses,
        exchanges: exchangeRows.map(serializeExchange),
        summary: {
          plannedTotal,
          actualTotal,
          byActivity,
          byCategory,
          currencyTotals,
          cashBalances,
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
    // A malformed rate payload (missing/negative/zero/non-finite rate) is a
    // semantic validation failure, not a malformed request line, so reject it
    // with 422 — the bad payload must never reach the database.
    const body = UpdateExternalTripBody.safeParse(req.body);
    if (!body.success) {
      res.status(422).json({ error: body.error.message });
      return;
    }

    // Distinguish "trip does not exist" (404) from "trip exists but you are not
    // its owner" (403): only the owner may rewrite the rate table. loadOwnedTrip
    // collapses both into null, so load the row directly here to tell them apart.
    const [trip] = await db
      .select()
      .from(tripsTable)
      .where(
        and(
          eq(tripsTable.id, params.data.tripId),
          isNull(tripsTable.deletedAt),
        ),
      );
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (trip.ownerId !== req.appUser!.id) {
      res.status(403).json({ error: "You do not own this trip" });
      return;
    }

    // Validate date ordering when both are being updated.
    const newStart = body.data.startDate;
    const newEnd = body.data.endDate;
    if (newStart !== undefined && newEnd !== undefined && newEnd < newStart) {
      res.status(422).json({ error: "End date must be on or after the start date" });
      return;
    }
    // If only one date changes, check it against the stored counterpart.
    if (newEnd !== undefined && newStart === undefined && newEnd < trip.startDate.split("T")[0]) {
      res.status(422).json({ error: "End date must be on or after the start date" });
      return;
    }
    if (newStart !== undefined && newEnd === undefined && trip.endDate.split("T")[0] < newStart) {
      res.status(422).json({ error: "End date must be on or after the start date" });
      return;
    }

    // Editable fields: rate table, total cash, trip name, destination, and
    // travel dates. Already-recorded expenses keep their frozen
    // exchangeRate/amountLak (no restatement); new rates apply solely to
    // expenses recorded afterwards. Changing the destination intentionally
    // does NOT regenerate the trip/project code — the code is frozen at
    // creation time.
    const tripUpdates: {
      exchangeRates?: typeof body.data.exchangeRates;
      totalCash?: number | null;
      cashAmounts?: { currency: string; amount: number }[] | null;
      creditCardAmounts?: { currency: string; amount: number }[] | null;
      totalCredit?: number | null;
      tripName?: string;
      destination?: string | null;
      startDate?: string;
      endDate?: string;
    } = {};
    if (body.data.exchangeRates !== undefined)
      tripUpdates.exchangeRates = body.data.exchangeRates;

    // Cash brought: the per-currency breakdown is authoritative when present —
    // the server derives the stored kip figure from it (using the incoming
    // rates when they are being updated in the same request, else the stored
    // ones) so breakdown and total can never drift apart. The legacy single
    // totalCash figure is honored only when no breakdown is sent, and clears
    // any stored breakdown so a stale one is never displayed alongside it.
    const effectiveRates =
      body.data.exchangeRates !== undefined
        ? body.data.exchangeRates
        : ((trip.exchangeRates ?? []) as { currency: string; rate: number }[]);
    if (body.data.cashAmounts !== undefined) {
      const entries = body.data.cashAmounts ?? [];
      if (entries.length === 0) {
        tripUpdates.cashAmounts = null;
        tripUpdates.totalCash = null;
      } else {
        const derived = deriveCashTotalLak(entries, effectiveRates);
        if ("missingCurrency" in derived) {
          res.status(422).json({
            error: `No exchange rate configured for ${derived.missingCurrency}; add a rate before recording cash in that currency`,
          });
          return;
        }
        tripUpdates.cashAmounts = entries;
        tripUpdates.totalCash = derived.totalLak;
      }
    } else if (body.data.totalCash !== undefined) {
      tripUpdates.totalCash = body.data.totalCash ?? null;
      tripUpdates.cashAmounts = null;
    } else if (
      body.data.exchangeRates !== undefined &&
      trip.cashAmounts &&
      trip.cashAmounts.length > 0
    ) {
      // Rates changed but the breakdown didn't: restate the derived kip total
      // with the new rates so the stored figure stays consistent with the
      // breakdown. Invariant: whenever cashAmounts is stored, totalCash must
      // be freshly derivable from it — so a rate update that would strand a
      // breakdown currency without a usable rate is rejected instead of
      // silently keeping a stale total.
      const derived = deriveCashTotalLak(trip.cashAmounts, effectiveRates);
      if ("missingCurrency" in derived) {
        res.status(422).json({
          error: `Cash was recorded in ${derived.missingCurrency}; keep a rate for it (or update the cash breakdown) before removing the rate`,
        });
        return;
      }
      tripUpdates.totalCash = derived.totalLak;
    }

    // Credit-card limit: same field-presence semantics as cashAmounts —
    // omitted = keep as-is, null/empty = remove the card, non-empty = replace
    // and re-derive the stored kip total with the effective rates.
    let removingCreditCard = false;
    if (body.data.creditCardAmounts !== undefined) {
      const entries = body.data.creditCardAmounts ?? [];
      if (entries.length === 0) {
        tripUpdates.creditCardAmounts = null;
        tripUpdates.totalCredit = null;
        // Invariant: an expense may only say CREDIT_CARD while the plan has a
        // card. Removing the card normalizes any stale CREDIT_CARD expenses
        // back to CASH (below) so the stored rows never contradict the plan.
        removingCreditCard = Boolean(
          trip.creditCardAmounts && trip.creditCardAmounts.length > 0,
        );
      } else {
        const derived = deriveCashTotalLak(entries, effectiveRates);
        if ("missingCurrency" in derived) {
          res.status(422).json({
            error: `No exchange rate configured for ${derived.missingCurrency}; add a rate before recording a credit limit in that currency`,
          });
          return;
        }
        tripUpdates.creditCardAmounts = entries;
        tripUpdates.totalCredit = derived.totalLak;
      }
    } else if (
      body.data.exchangeRates !== undefined &&
      trip.creditCardAmounts &&
      trip.creditCardAmounts.length > 0
    ) {
      // Rates changed but the credit breakdown didn't: restate its derived kip
      // total, rejecting a rate update that would strand a breakdown currency
      // without a usable rate (same invariant as cashAmounts).
      const derived = deriveCashTotalLak(trip.creditCardAmounts, effectiveRates);
      if ("missingCurrency" in derived) {
        res.status(422).json({
          error: `The credit limit was recorded in ${derived.missingCurrency}; keep a rate for it (or update the credit limit) before removing the rate`,
        });
        return;
      }
      tripUpdates.totalCredit = derived.totalLak;
    }
    if (body.data.tripName !== undefined)
      tripUpdates.tripName = body.data.tripName;
    if (body.data.destination !== undefined)
      tripUpdates.destination = body.data.destination ?? null;
    if (newStart !== undefined)
      tripUpdates.startDate = toDateOnly(newStart);
    if (newEnd !== undefined)
      tripUpdates.endDate = toDateOnly(newEnd);

    if (Object.keys(tripUpdates).length > 0) {
      await db
        .update(tripsTable)
        .set(tripUpdates)
        .where(eq(tripsTable.id, trip.id));
    }

    if (removingCreditCard) {
      // The plan no longer has a card — flip every live CREDIT_CARD expense
      // back to CASH so stored rows never claim a funding source that no
      // longer exists (the expense guard only protects future writes).
      await db
        .update(dailyExpensesTable)
        .set({ paymentMethod: "CASH" })
        .where(
          and(
            eq(dailyExpensesTable.tripId, trip.id),
            eq(dailyExpensesTable.paymentMethod, "CREDIT_CARD"),
            isNull(dailyExpensesTable.deletedAt),
          ),
        );
    }

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------

router.post(
  "/external/trips/:tripId/activities",
  requireAuth,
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
    const trip = await requireTripEditor(
      params.data.tripId,
      req.appUser!.id,
      res,
    );
    if (!trip) return;

    await db.insert(activitiesTable).values({
      tripId: trip.id,
      name: body.data.name.trim(),
      plannedAmount: body.data.plannedAmount ?? null,
      dayNumber: body.data.dayNumber ?? null,
    });

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

router.patch(
  "/external/activities/:activityId",
  requireAuth,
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
    const trip = await requireTripEditor(
      activity.tripId,
      req.appUser!.id,
      res,
      "Activity not found",
    );
    if (!trip) return;

    const updates: { name?: string; plannedAmount?: number | null; dayNumber?: number | null } = {};
    if (body.data.name !== undefined) updates.name = body.data.name.trim();
    if (body.data.plannedAmount !== undefined)
      updates.plannedAmount = body.data.plannedAmount ?? null;
    if (body.data.dayNumber !== undefined)
      updates.dayNumber = body.data.dayNumber ?? null;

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
    const trip = await requireTripEditor(
      activity.tripId,
      req.appUser!.id,
      res,
      "Activity not found",
    );
    if (!trip) return;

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
    const trip = await requireTripEditor(
      params.data.tripId,
      req.appUser!.id,
      res,
    );
    if (!trip) return;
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

    // Effective rates (configured + exchange-derived) so expenses can be
    // recorded in currencies the traveller exchanged into, at the rate they
    // actually got.
    const rates = await effectiveRatesForTrip(trip);
    const exchangeRate = data.exchangeRate ?? lakRate(data.currency, rates);
    const amountLak = data.amountPaid * exchangeRate;

    if (rejectPlaceholderForeignRate(res, data.currency, exchangeRate)) {
      return;
    }
    if (rejectNonFiniteAmounts(res, data.amountPaid, exchangeRate, amountLak)) {
      return;
    }

    // CREDIT_CARD is only meaningful on plans that actually have a credit
    // card configured; reject it otherwise so balances can't reference a
    // funding source that doesn't exist.
    const paymentMethod = data.paymentMethod ?? "CASH";
    if (
      paymentMethod === "CREDIT_CARD" &&
      !(trip.creditCardAmounts && trip.creditCardAmounts.length > 0)
    ) {
      res.status(422).json({
        error: "This plan has no credit card; add a credit limit before recording credit-card expenses",
      });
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
        dayNumber: data.dayNumber ?? null,
        timeSlot: data.timeSlot ?? null,
        paymentMethod,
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
    const trip = await requireTripEditor(
      existing.tripId,
      req.appUser!.id,
      res,
      "Expense not found",
    );
    if (!trip) return;
    const data = body.data;

    // Effective rates (configured + exchange-derived) — same contract as the
    // create route so edits into an exchanged currency convert correctly.
    const rates = await effectiveRatesForTrip(trip);
    const currency = data.currency ?? existing.currency;
    const amountPaid = data.amountPaid ?? Number(existing.amountPaid);
    const exchangeRate =
      data.exchangeRate ??
      (data.currency !== undefined
        ? lakRate(currency, rates)
        : Number(existing.exchangeRate));
    const amountLak = amountPaid * exchangeRate;

    if (rejectPlaceholderForeignRate(res, currency, exchangeRate)) {
      return;
    }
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

    // Payment method: omitted = keep the stored value; null normalizes to
    // CASH. CREDIT_CARD requires the plan to actually have a credit card.
    let paymentMethodUpdate: string | undefined = undefined;
    if (data.paymentMethod !== undefined) {
      const next = data.paymentMethod ?? "CASH";
      if (
        next === "CREDIT_CARD" &&
        !(trip.creditCardAmounts && trip.creditCardAmounts.length > 0)
      ) {
        res.status(422).json({
          error: "This plan has no credit card; add a credit limit before recording credit-card expenses",
        });
        return;
      }
      paymentMethodUpdate = next;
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
        ...(data.dayNumber !== undefined ? { dayNumber: data.dayNumber ?? null } : {}),
        ...(data.timeSlot !== undefined ? { timeSlot: data.timeSlot ?? null } : {}),
        ...(paymentMethodUpdate !== undefined
          ? { paymentMethod: paymentMethodUpdate }
          : {}),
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
    const trip = await requireTripEditor(
      existing.tripId,
      req.appUser!.id,
      res,
      "Expense not found",
    );
    if (!trip) return;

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

// ---------------------------------------------------------------------------
// Cash exchanges
// ---------------------------------------------------------------------------

/**
 * POST /external/trips/:tripId/exchanges
 *
 * Record a cash exchange: "gave amountGiven of fromCurrency, received
 * amountReceived of toCurrency". The rate is always derived from the two
 * amounts. The from-currency must have a usable effective rate (base/LAK/
 * configured/previously exchanged) — otherwise the received currency's kip
 * value can't be derived and every downstream total would corrupt.
 */
router.post(
  "/external/trips/:tripId/exchanges",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = CreateExternalExchangeParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = CreateExternalExchangeBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const trip = await requireTripEditor(
      params.data.tripId,
      req.appUser!.id,
      res,
    );
    if (!trip) return;

    const fromCurrency = body.data.fromCurrency.trim().toUpperCase();
    const toCurrency = body.data.toCurrency.trim().toUpperCase();
    if (fromCurrency === toCurrency) {
      res.status(400).json({
        error: "Exchange currencies must differ",
      });
      return;
    }

    const rates = await effectiveRatesForTrip(trip);
    const fromUsable =
      fromCurrency === "LAK" ||
      rates.some((r) => r.currency === fromCurrency && r.rate > 0);
    if (!fromUsable) {
      res.status(422).json({
        error: `No usable rate for ${fromCurrency}; add it to the plan's exchange rates first`,
      });
      return;
    }

    const [row] = await db
      .insert(externalExchangesTable)
      .values({
        tripId: trip.id,
        fromCurrency,
        amountGiven: body.data.amountGiven,
        toCurrency,
        amountReceived: body.data.amountReceived,
      })
      .returning();

    res.json(CreateExternalExchangeResponse.parse({ id: row.id }));
  },
);

/**
 * PATCH /external/exchanges/:exchangeId
 *
 * Edit a recorded exchange (typo fixes). Same access conventions as expenses:
 * 404 when the exchange (or access to its trip) doesn't exist, 403 view-only.
 */
router.patch(
  "/external/exchanges/:exchangeId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = UpdateExternalExchangeParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = UpdateExternalExchangeBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    const [existing] = await db
      .select()
      .from(externalExchangesTable)
      .where(eq(externalExchangesTable.id, params.data.exchangeId));
    if (!existing) {
      res.status(404).json({ error: "Exchange not found" });
      return;
    }
    const trip = await requireTripEditor(
      existing.tripId,
      req.appUser!.id,
      res,
      "Exchange not found",
    );
    if (!trip) return;

    const fromCurrency = (
      body.data.fromCurrency ?? existing.fromCurrency
    )
      .trim()
      .toUpperCase();
    const toCurrency = (body.data.toCurrency ?? existing.toCurrency)
      .trim()
      .toUpperCase();
    if (fromCurrency === toCurrency) {
      res.status(400).json({
        error: "Exchange currencies must differ",
      });
      return;
    }

    const all = await db
      .select()
      .from(externalExchangesTable)
      .where(eq(externalExchangesTable.tripId, trip.id))
      .orderBy(asc(externalExchangesTable.id));
    const others = all.filter((x) => x.id !== existing.id);

    // Validate the from-currency against rates derived WITHOUT this row —
    // an exchange must never justify its own from-currency's rate.
    if (fromCurrency !== "LAK") {
      const rates = computeEffectiveRates(
        (trip.exchangeRates ?? []) as ExchangeRate[],
        others,
      );
      if (!rates.some((r) => r.currency === fromCurrency && r.rate > 0)) {
        res.status(422).json({
          error: `No usable rate for ${fromCurrency}; add it to the plan's exchange rates first`,
        });
        return;
      }
    }

    // The edit must not strand expenses recorded in a currency whose only
    // rate source is this exchange (e.g. re-pointing the only USD→THB
    // exchange to VND while THB expenses exist).
    const updated: ExchangeRow = {
      ...existing,
      fromCurrency,
      toCurrency,
      amountGiven: body.data.amountGiven ?? existing.amountGiven,
      amountReceived: body.data.amountReceived ?? existing.amountReceived,
    };
    const stranded = await strandedExpenseCurrencies(trip, all, [
      ...others,
      updated,
    ]);
    if (stranded.length > 0) {
      res.status(422).json({
        error: `Cannot change this exchange: expenses are recorded in ${stranded.join(", ")} and rely on it for their rate. Edit or re-map those expenses first.`,
        code: "EXCHANGE_RATE_IN_USE",
        currencies: stranded,
      });
      return;
    }

    await db
      .update(externalExchangesTable)
      .set({
        fromCurrency,
        toCurrency,
        ...(body.data.amountGiven !== undefined
          ? { amountGiven: body.data.amountGiven }
          : {}),
        ...(body.data.amountReceived !== undefined
          ? { amountReceived: body.data.amountReceived }
          : {}),
      })
      .where(eq(externalExchangesTable.id, existing.id));

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

/**
 * DELETE /external/exchanges/:exchangeId
 *
 * Remove a recorded exchange. Derived rates and cash balances recompute at
 * read time, so no other rows need touching (already-recorded expenses keep
 * the rate they were stored with).
 */
router.delete(
  "/external/exchanges/:exchangeId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = DeleteExternalExchangeParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const [existing] = await db
      .select()
      .from(externalExchangesTable)
      .where(eq(externalExchangesTable.id, params.data.exchangeId));
    if (!existing) {
      res.status(404).json({ error: "Exchange not found" });
      return;
    }
    const trip = await requireTripEditor(
      existing.tripId,
      req.appUser!.id,
      res,
      "Exchange not found",
    );
    if (!trip) return;

    // Block the delete when this exchange is the only rate source for a
    // currency that still has expenses recorded in it — removing it would
    // strand those expenses without a usable rate and their kip totals would
    // silently fall back.
    const all = await db
      .select()
      .from(externalExchangesTable)
      .where(eq(externalExchangesTable.tripId, trip.id))
      .orderBy(asc(externalExchangesTable.id));
    const stranded = await strandedExpenseCurrencies(
      trip,
      all,
      all.filter((x) => x.id !== existing.id),
    );
    if (stranded.length > 0) {
      res.status(422).json({
        error: `Cannot delete this exchange: expenses are recorded in ${stranded.join(", ")} and rely on it for their rate. Edit or re-map those expenses first.`,
        code: "EXCHANGE_RATE_IN_USE",
        currencies: stranded,
      });
      return;
    }

    await db
      .delete(externalExchangesTable)
      .where(eq(externalExchangesTable.id, existing.id));

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

// ---------------------------------------------------------------------------
// Currency re-map
// ---------------------------------------------------------------------------

/**
 * POST /external/trips/:tripId/remap-currency
 *
 * Bulk-reassigns all non-deleted expenses in the trip that use `fromCurrency`
 * to `toCurrency`, recalculating amountLak from the trip's current rate for
 * the target currency. Only the trip owner may call this (same gate as rate
 * edits). The fromCurrency rate does NOT need to still exist in the trip's
 * exchangeRates — the call is typically made just before that rate is removed.
 */
router.post(
  "/external/trips/:tripId/remap-currency",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = RemapExternalCurrencyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = RemapExternalCurrencyBody.safeParse(req.body);
    if (!body.success) {
      res.status(422).json({ error: body.error.message });
      return;
    }

    const [trip] = await db
      .select()
      .from(tripsTable)
      .where(
        and(
          eq(tripsTable.id, params.data.tripId),
          isNull(tripsTable.deletedAt),
        ),
      );
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (trip.ownerId !== req.appUser!.id) {
      res.status(403).json({ error: "You do not own this trip" });
      return;
    }

    const { fromCurrency, toCurrency } = body.data;
    if (fromCurrency === toCurrency) {
      res.status(422).json({ error: "fromCurrency and toCurrency must differ" });
      return;
    }

    const rates = (trip.exchangeRates ?? []) as ExchangeRate[];

    // Validate that the target currency has a known rate in the trip's exchange
    // rate table. LAK is the base currency and always resolves to 1; any other
    // currency must have an explicit entry. Without this guard, lakRate() falls
    // back silently to 1, producing corrupt amountLak values.
    if (toCurrency !== "LAK") {
      const hasRate = rates.some((r) => r.currency === toCurrency && r.rate > 0);
      if (!hasRate) {
        res.status(422).json({
          error: `No exchange rate for ${toCurrency} exists in this trip. Add a rate for ${toCurrency} before remapping expenses to it.`,
        });
        return;
      }
    }

    const toRate = lakRate(toCurrency, rates);

    // Fetch all affected expenses so we can recompute amountLak individually.
    const affected = await db
      .select({
        id: dailyExpensesTable.id,
        amountPaid: dailyExpensesTable.amountPaid,
      })
      .from(dailyExpensesTable)
      .where(
        and(
          eq(dailyExpensesTable.tripId, trip.id),
          eq(dailyExpensesTable.currency, fromCurrency),
          isNull(dailyExpensesTable.deletedAt),
        ),
      );

    // All updates run inside a single transaction so a mid-loop failure
    // rolls back every already-applied change, leaving no half-reassigned rows.
    await db.transaction(async (tx) => {
      for (const e of affected) {
        const amountPaid = toFiniteNumber(e.amountPaid);
        const amountLak = amountPaid * toRate;
        await tx
          .update(dailyExpensesTable)
          .set({ currency: toCurrency, exchangeRate: toRate, amountLak })
          .where(eq(dailyExpensesTable.id, e.id));
      }
    });

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

// ---------------------------------------------------------------------------
// Plan sharing
// ---------------------------------------------------------------------------

/**
 * GET the share roster for an external plan. Any collaborator (or the owner)
 * may read who a plan is shared with — that's useful context for view-only
 * users too. The owner appears as an OWNER entry (synthesised when no explicit
 * OWNER collaborator row exists, e.g. legacy trips).
 */
router.get(
  "/external/trips/:tripId/shares",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ExternalShareParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const access = await loadAccessibleTrip(params.data.tripId, req.appUser!.id);
    if (!access) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    const { trip } = access;

    const rows = await db
      .select({
        userId: tripCollaboratorsTable.userId,
        userName: usersTable.fullName,
        email: usersTable.email,
        avatarUrl: usersTable.avatarUrl,
        department: usersTable.department,
        role: tripCollaboratorsTable.role,
        joinedAt: tripCollaboratorsTable.joinedAt,
      })
      .from(tripCollaboratorsTable)
      .innerJoin(usersTable, eq(tripCollaboratorsTable.userId, usersTable.id))
      .where(eq(tripCollaboratorsTable.tripId, trip.id));

    const shares = rows.map((r) => ({
      userId: r.userId,
      userName: r.userName,
      email: r.email,
      avatarUrl: r.avatarUrl,
      department: r.department,
      permission: roleToPermission(r.role as TripRole) ?? "VIEW",
      isOwner: r.role === "OWNER",
      joinedAt:
        r.joinedAt instanceof Date ? r.joinedAt.toISOString() : r.joinedAt,
    }));

    // Guarantee the owner is always represented even if no collaborator row was
    // ever seeded (legacy trips created before the owner-row convention).
    if (!shares.some((s) => s.isOwner)) {
      const [owner] = await db
        .select({
          userId: usersTable.id,
          userName: usersTable.fullName,
          email: usersTable.email,
          avatarUrl: usersTable.avatarUrl,
          department: usersTable.department,
        })
        .from(usersTable)
        .where(eq(usersTable.id, trip.ownerId));
      if (owner) {
        shares.unshift({
          userId: owner.userId,
          userName: owner.userName,
          email: owner.email,
          avatarUrl: owner.avatarUrl,
          department: owner.department,
          permission: "OWNER",
          isOwner: true,
          joinedAt:
            trip.createdAt instanceof Date
              ? trip.createdAt.toISOString()
              : new Date().toISOString(),
        });
      }
    }

    res.json(ListExternalSharesResponse.parse(shares));
  },
);

/**
 * Add (or re-permission) a collaborator on an external plan. Owner-only. The
 * added user may be external OR an employee; either way they reach the plan via
 * the external activities view. The owner cannot be added/demoted here.
 */
router.post(
  "/external/trips/:tripId/shares",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ExternalShareParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = AddExternalShareBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const access = await loadAccessibleTrip(params.data.tripId, req.appUser!.id);
    if (!access) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (access.role !== "OWNER") {
      res.status(403).json({ error: "Only the plan owner can manage sharing" });
      return;
    }
    const { trip } = access;

    if (body.data.userId === trip.ownerId) {
      res
        .status(400)
        .json({ error: "The plan owner already has full access" });
      return;
    }

    const [target] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, body.data.userId));
    if (!target) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const role = permissionToRole(body.data.permission);
    const [existing] = await db
      .select({ userId: tripCollaboratorsTable.userId })
      .from(tripCollaboratorsTable)
      .where(
        and(
          eq(tripCollaboratorsTable.tripId, trip.id),
          eq(tripCollaboratorsTable.userId, body.data.userId),
        ),
      );

    if (existing) {
      await db
        .update(tripCollaboratorsTable)
        .set({ role })
        .where(
          and(
            eq(tripCollaboratorsTable.tripId, trip.id),
            eq(tripCollaboratorsTable.userId, body.data.userId),
          ),
        );
    } else {
      await db.insert(tripCollaboratorsTable).values({
        tripId: trip.id,
        userId: body.data.userId,
        role,
        invitedBy: req.appUser!.id,
      });
    }

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

/**
 * Change a collaborator's permission (EDIT/VIEW). Owner-only. The owner's own
 * permission is immutable through this endpoint.
 */
router.patch(
  "/external/trips/:tripId/shares/:userId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ExternalShareUserParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = UpdateExternalShareBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const access = await loadAccessibleTrip(params.data.tripId, req.appUser!.id);
    if (!access) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (access.role !== "OWNER") {
      res.status(403).json({ error: "Only the plan owner can manage sharing" });
      return;
    }
    const { trip } = access;

    if (params.data.userId === trip.ownerId) {
      res.status(400).json({ error: "The plan owner's access cannot be changed" });
      return;
    }

    const [existing] = await db
      .select({ role: tripCollaboratorsTable.role })
      .from(tripCollaboratorsTable)
      .where(
        and(
          eq(tripCollaboratorsTable.tripId, trip.id),
          eq(tripCollaboratorsTable.userId, params.data.userId),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Share not found" });
      return;
    }
    if (existing.role === "OWNER") {
      res.status(400).json({ error: "The plan owner's access cannot be changed" });
      return;
    }

    await db
      .update(tripCollaboratorsTable)
      .set({ role: permissionToRole(body.data.permission) })
      .where(
        and(
          eq(tripCollaboratorsTable.tripId, trip.id),
          eq(tripCollaboratorsTable.userId, params.data.userId),
        ),
      );

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

/**
 * Remove a collaborator from an external plan. Owner-only. The owner cannot be
 * removed.
 */
router.delete(
  "/external/trips/:tripId/shares/:userId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ExternalShareUserParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const access = await loadAccessibleTrip(params.data.tripId, req.appUser!.id);
    if (!access) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (access.role !== "OWNER") {
      res.status(403).json({ error: "Only the plan owner can manage sharing" });
      return;
    }
    const { trip } = access;

    if (params.data.userId === trip.ownerId) {
      res.status(400).json({ error: "The plan owner cannot be removed" });
      return;
    }

    const [existing] = await db
      .select({ role: tripCollaboratorsTable.role })
      .from(tripCollaboratorsTable)
      .where(
        and(
          eq(tripCollaboratorsTable.tripId, trip.id),
          eq(tripCollaboratorsTable.userId, params.data.userId),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Share not found" });
      return;
    }
    if (existing.role === "OWNER") {
      res.status(400).json({ error: "The plan owner cannot be removed" });
      return;
    }

    await db
      .delete(tripCollaboratorsTable)
      .where(
        and(
          eq(tripCollaboratorsTable.tripId, trip.id),
          eq(tripCollaboratorsTable.userId, params.data.userId),
        ),
      );

    res.json(ExternalMutationResponse.parse({ success: true }));
  },
);

export default router;
