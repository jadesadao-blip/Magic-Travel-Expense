import { eq, and, sql } from "drizzle-orm";
import {
  db,
  advanceCashRecordsTable,
  exchangeLogsTable,
  dailyExpensesTable,
} from "@workspace/db";

export interface TripSettlementResult {
  advance_usd: number;
  exchanged_usd: number;
  remaining_usd: number;
  advance_fcy: number;
  spent_fcy: number;
  remaining_fcy: number;
  returned_fcy_as_usd: number;
  returned_fcy_amount: number;
  total_returned_usd: number;
  net_expense_usd: number;
  fcy_code: string | null;
  weightedExchangeRate: number;
}

export async function calculateTripSettlement(tripId: number): Promise<TripSettlementResult> {
  // STEP A: Get advance in USD
  const advanceRows = await db
    .select({ total: sql<number>`COALESCE(SUM(${advanceCashRecordsTable.amount}), 0)` })
    .from(advanceCashRecordsTable)
    .where(
      and(
        eq(advanceCashRecordsTable.tripId, tripId),
        eq(advanceCashRecordsTable.currency, "USD"),
      ),
    );
  const advance_usd = Number(advanceRows[0]?.total ?? 0);

  // STEP B: Get all OUT exchanges (USD → FCY)
  const outRows = await db
    .select({
      exchanged_usd: sql<number>`COALESCE(SUM(${exchangeLogsTable.fromAmount}), 0)`,
      obtained_fcy: sql<number>`COALESCE(SUM(${exchangeLogsTable.toAmount}), 0)`,
      fcy_code: sql<string>`MAX(${exchangeLogsTable.toCurrency})`,
    })
    .from(exchangeLogsTable)
    .where(
      and(
        eq(exchangeLogsTable.tripId, tripId),
        eq(exchangeLogsTable.direction, "OUT"),
      ),
    );
  const exchanged_usd = Number(outRows[0]?.exchanged_usd ?? 0);
  const advance_fcy = Number(outRows[0]?.obtained_fcy ?? 0);
  const fcy_code = outRows[0]?.fcy_code ?? null;

  // STEP C: Get all expenses in foreign currency
  let spent_fcy = 0;
  if (fcy_code) {
    const expenseRows = await db
      .select({
        spent: sql<number>`COALESCE(SUM(${dailyExpensesTable.amountPaid}), 0)`,
      })
      .from(dailyExpensesTable)
      .where(
        and(
          eq(dailyExpensesTable.tripId, tripId),
          eq(dailyExpensesTable.currency, fcy_code),
        ),
      );
    spent_fcy = Number(expenseRows[0]?.spent ?? 0);
  }

  // STEP D: Get all IN exchanges (FCY → USD, return conversion)
  const inRows = await db
    .select({
      returned_fcy_amount: sql<number>`COALESCE(SUM(${exchangeLogsTable.fromAmount}), 0)`,
      returned_as_usd: sql<number>`COALESCE(SUM(${exchangeLogsTable.toAmount}), 0)`,
    })
    .from(exchangeLogsTable)
    .where(
      and(
        eq(exchangeLogsTable.tripId, tripId),
        eq(exchangeLogsTable.direction, "IN"),
      ),
    );
  const returned_fcy_as_usd = Number(inRows[0]?.returned_as_usd ?? 0);
  const returned_fcy_amount = Number(inRows[0]?.returned_fcy_amount ?? 0);

  // STEP E: Calculate remaining and net
  const remaining_usd = advance_usd - exchanged_usd;
  const remaining_fcy = advance_fcy - spent_fcy - returned_fcy_amount;
  const net_expense_usd = advance_usd - remaining_usd - returned_fcy_as_usd;
  const total_returned_usd = remaining_usd + returned_fcy_as_usd;

  // STEP F: Weighted average rate (FCY per USD) across all OUT exchanges.
  // weightedRate = SUM(toAmount) / SUM(fromAmount) = advance_fcy / exchanged_usd.
  // Used for display-only USD equivalents of FCY expenses (not persisted).
  const weightedRate = exchanged_usd > 0 ? advance_fcy / exchanged_usd : 1;

  return {
    advance_usd,
    exchanged_usd,
    remaining_usd,
    advance_fcy,
    spent_fcy,
    remaining_fcy,
    returned_fcy_as_usd,
    returned_fcy_amount,
    total_returned_usd,
    net_expense_usd,
    fcy_code,
    weightedExchangeRate: weightedRate,
  };
}
