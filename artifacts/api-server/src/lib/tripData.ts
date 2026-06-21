import { eq, inArray, sql, and, isNull } from "drizzle-orm";
import {
  db,
  budgetCategoriesTable,
  dailyExpensesTable,
  attachmentsTable,
  type Trip,
  type DailyExpense,
  type BudgetCategory,
} from "@workspace/db";
import { isExpenseDateOutsideRange } from "./dateValidation";

type ExchangeRates = { currency: string; rate: number }[];

export function lakRate(currency: string, rates: ExchangeRates): number {
  if (!currency || currency === "LAK") return 1;
  const r = rates.find((e) => e.currency === currency);
  return r && r.rate > 0 ? r.rate : 1;
}

export function dayNumberFor(startDate: string, expenseDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const cur = new Date(`${expenseDate}T00:00:00Z`).getTime();
  const diff = Math.floor((cur - start) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff + 1 : 1;
}

/**
 * Sum allocated budget per trip using the frozen rateSnapshot stored at
 * category-creation time. This ensures historical accuracy even if trip
 * exchange rates are later updated.
 */
export async function budgetByTrips(
  tripIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (tripIds.length === 0) return map;
  const rows = await db
    .select({
      tripId: budgetCategoriesTable.tripId,
      allocatedAmount: budgetCategoriesTable.allocatedAmount,
      rateSnapshot: budgetCategoriesTable.rateSnapshot,
    })
    .from(budgetCategoriesTable)
    .where(inArray(budgetCategoriesTable.tripId, tripIds));
  for (const r of rows) {
    const lak = Number(r.allocatedAmount) * (r.rateSnapshot ?? 1);
    map.set(r.tripId, (map.get(r.tripId) ?? 0) + lak);
  }
  return map;
}

export async function spentByTrips(
  tripIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (tripIds.length === 0) return map;
  const rows = await db
    .select({
      tripId: dailyExpensesTable.tripId,
      total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)`,
    })
    .from(dailyExpensesTable)
    .where(and(inArray(dailyExpensesTable.tripId, tripIds), isNull(dailyExpensesTable.deletedAt)))
    .groupBy(dailyExpensesTable.tripId);
  for (const r of rows) map.set(r.tripId, Number(r.total));
  return map;
}

export async function spentByCategories(
  tripId: number,
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  const rows = await db
    .select({
      categoryId: dailyExpensesTable.categoryId,
      total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)`,
    })
    .from(dailyExpensesTable)
    .where(and(eq(dailyExpensesTable.tripId, tripId), isNull(dailyExpensesTable.deletedAt)))
    .groupBy(dailyExpensesTable.categoryId);
  for (const r of rows) {
    if (r.categoryId != null) map.set(r.categoryId, Number(r.total));
  }
  return map;
}

export type TopCategory = {
  categoryName: string;
  pct: number;
  over: boolean;
};

/**
 * Uses rateSnapshot (frozen at category creation) so budget percentages
 * are immune to mid-trip exchange rate changes.
 */
export async function topCategoryByTrips(
  tripIds: number[],
): Promise<Map<number, TopCategory>> {
  const result = new Map<number, TopCategory>();
  if (tripIds.length === 0) return result;

  const cats = await db
    .select({
      id: budgetCategoriesTable.id,
      tripId: budgetCategoriesTable.tripId,
      categoryName: budgetCategoriesTable.categoryName,
      allocatedAmount: budgetCategoriesTable.allocatedAmount,
      rateSnapshot: budgetCategoriesTable.rateSnapshot,
    })
    .from(budgetCategoriesTable)
    .where(inArray(budgetCategoriesTable.tripId, tripIds));

  const expRows = await db
    .select({
      tripId: dailyExpensesTable.tripId,
      categoryId: dailyExpensesTable.categoryId,
      total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)`,
    })
    .from(dailyExpensesTable)
    .where(and(inArray(dailyExpensesTable.tripId, tripIds), isNull(dailyExpensesTable.deletedAt)))
    .groupBy(dailyExpensesTable.tripId, dailyExpensesTable.categoryId);

  const spentMap = new Map<string, number>();
  for (const r of expRows) {
    if (r.categoryId != null) {
      spentMap.set(`${r.tripId}:${r.categoryId}`, Number(r.total));
    }
  }

  for (const cat of cats) {
    const rate = cat.rateSnapshot ?? 1;
    const allocatedLak = Number(cat.allocatedAmount) * rate;
    if (allocatedLak <= 0) continue;
    const spent = spentMap.get(`${cat.tripId}:${cat.id}`) ?? 0;
    const pct = (spent / allocatedLak) * 100;
    const existing = result.get(cat.tripId);
    if (!existing || pct > existing.pct) {
      result.set(cat.tripId, {
        categoryName: cat.categoryName,
        pct: Math.round(pct),
        over: spent > allocatedLak,
      });
    }
  }

  return result;
}

export function serializeTrip(
  trip: Trip,
  ownerName: string,
  totalBudget: number,
  totalSpent: number,
  noBillCount?: number,
) {
  return {
    id: trip.id,
    tripName: trip.tripName,
    destination: trip.destination,
    projectCode: trip.projectCode ?? null,
    startDate: trip.startDate,
    endDate: trip.endDate,
    baseCurrency: trip.baseCurrency,
    status: trip.status,
    ownerId: trip.ownerId,
    ownerName,
    totalBudget,
    totalSpent,
    exchangeRates: trip.exchangeRates ?? [],
    createdAt: trip.createdAt,
    planEdited: trip.planEdited ?? false,
    rejectionNote: trip.rejectionNote ?? null,
    noBillLimitLak: trip.noBillLimitLak ?? null,
    noBillCount: noBillCount ?? 0,
    perDiemEnabled: trip.perDiemEnabled,
    participants: (trip.participants as { userId: number | null; userName: string; role: string; accommodationRate: number; levelNumber?: number | null; perDiemRate?: number | null; isExternalGuest?: boolean | null }[] | null) ?? undefined,
  };
}

export async function noBillCountByTrips(
  tripIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (tripIds.length === 0) return map;
  const rows = await db
    .select({
      tripId: dailyExpensesTable.tripId,
      cnt: sql<number>`cast(count(*) as integer)`,
    })
    .from(dailyExpensesTable)
    .where(and(inArray(dailyExpensesTable.tripId, tripIds), eq(dailyExpensesTable.isNoBill, true), isNull(dailyExpensesTable.deletedAt)))
    .groupBy(dailyExpensesTable.tripId);
  for (const r of rows) map.set(r.tripId, Number(r.cnt));
  return map;
}

/**
 * Serializes a budget category. Uses the frozen rateSnapshot stored on the
 * record — the optional exchangeRates argument is ignored (kept for backward
 * compatibility with callers that haven't been updated yet).
 */
export function serializeCategory(
  category: BudgetCategory,
  spent: number,
  _exchangeRates?: ExchangeRates,
) {
  const rate = category.rateSnapshot ?? 1;
  const allocatedAmountLak = category.allocatedAmount * rate;
  return {
    id: category.id,
    tripId: category.tripId,
    categoryName: category.categoryName,
    subItem: category.subItem ?? null,
    currency: category.currency ?? "LAK",
    allocatedAmount: category.allocatedAmount,
    allocatedAmountLak,
    spentAmount: spent,
    remaining: allocatedAmountLak - spent,
  };
}

export type AttachmentRow = {
  id: number;
  expenseId: number;
  fileType: string;
  fileUrl: string;
};

export function serializeExpense(
  expense: DailyExpense,
  startDate: string,
  endDate: string,
  categoryName: string | null,
  attachments: AttachmentRow[],
) {
  return {
    id: expense.id,
    tripId: expense.tripId,
    categoryId: expense.categoryId,
    categoryName,
    expenseDate: expense.expenseDate,
    dayNumber: dayNumberFor(startDate, expense.expenseDate),
    description: expense.description,
    amountPaid: expense.amountPaid,
    currency: expense.currency,
    exchangeRate: expense.exchangeRate,
    amountLak: expense.amountLak,
    budgetAmount: expense.budgetAmount ?? null,
    advanceCashSubCategoryId: expense.advanceCashSubCategoryId ?? null,
    isNoBill: expense.isNoBill,
    remark: expense.remark,
    isAutoGenerated: expense.isAutoGenerated ?? false,
    participantUserId: expense.participantUserId ?? null,
    recordedBy: expense.recordedBy ?? null,
    roomType: expense.roomType ?? null,
    roomOccupants: (expense.roomOccupants as { userId: number | null; userName: string }[] | null) ?? null,
    splitMethod: (expense.splitMethod as "PROPORTIONAL" | "EQUAL" | "CUSTOM" | null) ?? null,
    splitDetails: (expense.splitDetails as { userId: number | null; userName: string; allocatedRate: number; allocatedAmountLak: number }[] | null) ?? null,
    attachments: attachments.map((a) => ({
      id: a.id,
      expenseId: a.expenseId,
      fileType: a.fileType,
      fileUrl: a.fileUrl,
    })),
    isOutsideTripRange: isExpenseDateOutsideRange(expense.expenseDate, startDate, endDate),
    createdAt: expense.createdAt,
  };
}

/**
 * Returns distinct trip IDs where at least one budget category has
 * actualLak > allocatedLak.  Used for server-side hasOverBudget filtering.
 */
export async function getOverBudgetTripIds(): Promise<number[]> {
  const cats = await db
    .select({
      id: budgetCategoriesTable.id,
      tripId: budgetCategoriesTable.tripId,
      allocatedAmount: budgetCategoriesTable.allocatedAmount,
      rateSnapshot: budgetCategoriesTable.rateSnapshot,
    })
    .from(budgetCategoriesTable);

  if (cats.length === 0) return [];

  const allTripIds = [...new Set(cats.map((c) => c.tripId))];

  const expRows = await db
    .select({
      tripId: dailyExpensesTable.tripId,
      categoryId: dailyExpensesTable.categoryId,
      total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)`,
    })
    .from(dailyExpensesTable)
    .where(and(inArray(dailyExpensesTable.tripId, allTripIds), isNull(dailyExpensesTable.deletedAt)))
    .groupBy(dailyExpensesTable.tripId, dailyExpensesTable.categoryId);

  const spentMap = new Map<string, number>();
  for (const r of expRows) {
    if (r.categoryId != null) {
      spentMap.set(`${r.tripId}:${r.categoryId}`, Number(r.total));
    }
  }

  const overBudgetIds = new Set<number>();
  for (const cat of cats) {
    const allocatedLak = Number(cat.allocatedAmount) * (cat.rateSnapshot ?? 1);
    const actualLak = spentMap.get(`${cat.tripId}:${cat.id}`) ?? 0;
    if (actualLak > allocatedLak) {
      overBudgetIds.add(cat.tripId);
    }
  }

  return [...overBudgetIds];
}

/**
 * For each trip, returns true if any budget category has actualLak > allocatedLak.
 * Uses a single pair of queries (no N+1).
 */
export async function hasOverBudgetByTrips(
  tripIds: number[],
): Promise<Map<number, boolean>> {
  const result = new Map<number, boolean>();
  if (tripIds.length === 0) return result;

  const cats = await db
    .select({
      id: budgetCategoriesTable.id,
      tripId: budgetCategoriesTable.tripId,
      allocatedAmount: budgetCategoriesTable.allocatedAmount,
      rateSnapshot: budgetCategoriesTable.rateSnapshot,
    })
    .from(budgetCategoriesTable)
    .where(inArray(budgetCategoriesTable.tripId, tripIds));

  const expRows = await db
    .select({
      tripId: dailyExpensesTable.tripId,
      categoryId: dailyExpensesTable.categoryId,
      total: sql<number>`coalesce(sum(${dailyExpensesTable.amountLak}), 0)`,
    })
    .from(dailyExpensesTable)
    .where(and(inArray(dailyExpensesTable.tripId, tripIds), isNull(dailyExpensesTable.deletedAt)))
    .groupBy(dailyExpensesTable.tripId, dailyExpensesTable.categoryId);

  const spentMap = new Map<string, number>();
  for (const r of expRows) {
    if (r.categoryId != null) {
      spentMap.set(`${r.tripId}:${r.categoryId}`, Number(r.total));
    }
  }

  for (const cat of cats) {
    const allocatedLak = Number(cat.allocatedAmount) * (cat.rateSnapshot ?? 1);
    const actualLak = spentMap.get(`${cat.tripId}:${cat.id}`) ?? 0;
    if (actualLak > allocatedLak) {
      result.set(cat.tripId, true);
    } else if (!result.has(cat.tripId)) {
      result.set(cat.tripId, false);
    }
  }

  for (const id of tripIds) {
    if (!result.has(id)) result.set(id, false);
  }

  return result;
}

export async function attachmentsByExpenses(
  expenseIds: number[],
): Promise<Map<number, AttachmentRow[]>> {
  const map = new Map<number, AttachmentRow[]>();
  if (expenseIds.length === 0) return map;
  const rows = await db
    .select()
    .from(attachmentsTable)
    .where(inArray(attachmentsTable.expenseId, expenseIds));
  for (const r of rows) {
    const list = map.get(r.expenseId) ?? [];
    list.push({
      id: r.id,
      expenseId: r.expenseId,
      fileType: r.fileType,
      fileUrl: r.fileUrl,
    });
    map.set(r.expenseId, list);
  }
  return map;
}
