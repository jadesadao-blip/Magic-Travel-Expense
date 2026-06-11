import { eq, and, asc, sql } from "drizzle-orm";
import {
  db,
  advanceCashRecordsTable,
  exchangeLogsTable,
  dailyExpensesTable,
  attachmentsTable,
} from "@workspace/db";

export type LedgerRowType = "ADVANCE" | "EXCHANGE_OUT" | "EXCHANGE_IN" | "EXPENSE";

export interface LedgerRow {
  type: LedgerRowType;
  date: string;
  description: string;
  usd_paid_out?: number;
  usd_received?: number;
  usd_running: number;
  fcy_paid_out?: number;
  fcy_received?: number;
  fcy_running: number;
  has_receipt?: boolean;
}

interface ExchangeItem {
  kind: "exchange";
  date: string;
  id: number;
  direction: string;
  fromCurrency: string;
  fromAmount: number;
  toCurrency: string;
  toAmount: number;
  exchangeRate: number;
  receiptUrl: string | null;
}

interface ExpenseItem {
  kind: "expense";
  date: string;
  id: number;
  description: string | null;
  amountPaid: number;
  currency: string;
  hasReceipt: boolean;
}

type TimelineItem = ExchangeItem | ExpenseItem;

export async function buildTripLedger(tripId: number): Promise<LedgerRow[]> {
  // Get advance in USD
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

  // Get all exchange logs
  const exchanges = await db
    .select()
    .from(exchangeLogsTable)
    .where(eq(exchangeLogsTable.tripId, tripId))
    .orderBy(asc(exchangeLogsTable.exchangeDate), asc(exchangeLogsTable.id));

  // Determine fcy_code from OUT exchanges
  const fcyCode = exchanges.find((e) => e.direction === "OUT")?.toCurrency ?? null;

  // Get all expenses
  const expenses = await db
    .select()
    .from(dailyExpensesTable)
    .where(eq(dailyExpensesTable.tripId, tripId))
    .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id));

  // Get expense IDs that have attachments
  const expenseIds = expenses.map((e) => e.id);
  const receiptSet = new Set<number>();
  if (expenseIds.length > 0) {
    const attachRows = await db
      .select({ expenseId: attachmentsTable.expenseId })
      .from(attachmentsTable)
      .where(
        and(
          sql`${attachmentsTable.expenseId} = ANY(${sql.raw(`ARRAY[${expenseIds.join(",")}]::int[]`)})`,
        ),
      );
    for (const r of attachRows) {
      if (r.expenseId != null) receiptSet.add(r.expenseId);
    }
  }

  // Build timeline items
  const timeline: TimelineItem[] = [];

  for (const ex of exchanges) {
    timeline.push({
      kind: "exchange",
      date: ex.exchangeDate,
      id: ex.id,
      direction: ex.direction,
      fromCurrency: ex.fromCurrency,
      fromAmount: ex.fromAmount,
      toCurrency: ex.toCurrency,
      toAmount: ex.toAmount,
      exchangeRate: ex.exchangeRate,
      receiptUrl: ex.receiptUrl ?? null,
    });
  }

  for (const exp of expenses) {
    timeline.push({
      kind: "expense",
      date: exp.expenseDate,
      id: exp.id,
      description: exp.description ?? null,
      amountPaid: exp.amountPaid,
      currency: exp.currency,
      hasReceipt: receiptSet.has(exp.id),
    });
  }

  // Sort by date then id
  timeline.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.id - b.id;
  });

  // Build ledger rows with running balances
  const rows: LedgerRow[] = [];
  let usd_balance = advance_usd;
  let fcy_balance = 0;

  // Opening advance row
  rows.push({
    type: "ADVANCE",
    date: "",
    description: "ຮັບເງິນຈາກຫ້ອງການ",
    usd_received: advance_usd,
    usd_running: advance_usd,
    fcy_running: 0,
  });

  for (const item of timeline) {
    if (item.kind === "exchange") {
      if (item.direction === "OUT") {
        usd_balance -= item.fromAmount;
        fcy_balance += item.toAmount;
        rows.push({
          type: "EXCHANGE_OUT",
          date: item.date,
          description: `ແລກ ${item.fromCurrency} → ${item.toCurrency} (rate: ${item.exchangeRate.toLocaleString()})`,
          usd_paid_out: item.fromAmount,
          usd_running: usd_balance,
          fcy_received: item.toAmount,
          fcy_running: fcy_balance,
          has_receipt: !!item.receiptUrl,
        });
      } else {
        fcy_balance -= item.fromAmount;
        usd_balance += item.toAmount;
        rows.push({
          type: "EXCHANGE_IN",
          date: item.date,
          description: `ແລກ ${item.fromCurrency} ຄືນ ${item.toCurrency} (rate: ${item.exchangeRate.toLocaleString()})`,
          fcy_paid_out: item.fromAmount,
          fcy_running: fcy_balance,
          usd_received: item.toAmount,
          usd_running: usd_balance,
          has_receipt: !!item.receiptUrl,
        });
      }
    } else {
      if (item.currency === "USD") {
        usd_balance -= item.amountPaid;
      } else if (fcyCode && item.currency === fcyCode) {
        fcy_balance -= item.amountPaid;
      }
      const isUsdExpense = item.currency === "USD";
      const isFcyExpense = !!fcyCode && item.currency === fcyCode;
      rows.push({
        type: "EXPENSE",
        date: item.date,
        description: item.description ?? "(ບໍ່ມີຊື່)",
        usd_paid_out: isUsdExpense ? item.amountPaid : undefined,
        fcy_paid_out: isFcyExpense ? item.amountPaid : undefined,
        usd_running: usd_balance,
        fcy_running: fcy_balance,
        has_receipt: item.hasReceipt,
      });
    }
  }

  return rows;
}
