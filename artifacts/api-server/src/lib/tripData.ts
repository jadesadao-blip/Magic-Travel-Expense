import { eq, inArray, sql } from "drizzle-orm";
import {
  db,
  budgetCategoriesTable,
  dailyExpensesTable,
  attachmentsTable,
  type Trip,
  type DailyExpense,
  type BudgetCategory,
} from "@workspace/db";

export function dayNumberFor(startDate: string, expenseDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const cur = new Date(`${expenseDate}T00:00:00Z`).getTime();
  const diff = Math.floor((cur - start) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff + 1 : 1;
}

export async function budgetByTrips(
  tripIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (tripIds.length === 0) return map;
  const rows = await db
    .select({
      tripId: budgetCategoriesTable.tripId,
      total: sql<number>`coalesce(sum(${budgetCategoriesTable.allocatedAmount}), 0)`,
    })
    .from(budgetCategoriesTable)
    .where(inArray(budgetCategoriesTable.tripId, tripIds))
    .groupBy(budgetCategoriesTable.tripId);
  for (const r of rows) map.set(r.tripId, Number(r.total));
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
    .where(inArray(dailyExpensesTable.tripId, tripIds))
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
    .where(eq(dailyExpensesTable.tripId, tripId))
    .groupBy(dailyExpensesTable.categoryId);
  for (const r of rows) {
    if (r.categoryId != null) map.set(r.categoryId, Number(r.total));
  }
  return map;
}

export function serializeTrip(
  trip: Trip,
  ownerName: string,
  totalBudget: number,
  totalSpent: number,
) {
  return {
    id: trip.id,
    tripName: trip.tripName,
    destination: trip.destination,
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
  };
}

export function serializeCategory(
  category: BudgetCategory,
  spent: number,
) {
  return {
    id: category.id,
    tripId: category.tripId,
    categoryName: category.categoryName,
    allocatedAmount: category.allocatedAmount,
    spentAmount: spent,
    remaining: category.allocatedAmount - spent,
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
    isNoBill: expense.isNoBill,
    remark: expense.remark,
    attachments: attachments.map((a) => ({
      id: a.id,
      expenseId: a.expenseId,
      fileType: a.fileType,
      fileUrl: a.fileUrl,
    })),
    createdAt: expense.createdAt,
  };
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
