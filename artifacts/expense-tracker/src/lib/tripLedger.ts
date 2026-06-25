import type { TimelineDay } from "@workspace/api-client-react";

const CURRENCY_SYMBOLS: Record<string, string> = {
  LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
  SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
};

const ZERO_DECIMAL = ["LAK", "VND", "KRW", "JPY"];

export function getCurrencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] ?? currency;
}

export function fmtLedgerCurrency(value: number, currency: string): string {
  const decimals = ZERO_DECIMAL.includes(currency) ? 0 : 2;
  const num = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(value));
  const sym = getCurrencySymbol(currency);
  return sym !== currency ? `${sym}${num}` : `${num} ${currency}`;
}

export interface LedgerEvent {
  date: string;
  label: string;
  kind: "advance" | "exchange" | "expense";
  deltas: Record<string, number>; // currency -> signed amount (in = +, out = -)
}

export type LedgerEventWithSnapshot = LedgerEvent & {
  snapshot: Record<string, number>;
};

export interface ExchangeLogLike {
  exchangeDate: string;
  fromCurrency: string;
  fromAmount: number;
  toCurrency: string;
  toAmount: number;
  /**
   * "OUT" = reserve exchanged into a foreign currency (the normal case).
   * "IN" = a reverse exchange, converting leftover foreign currency back into
   * the reserve currency. When omitted, treated as "OUT" for backward
   * compatibility.
   */
  direction?: string | null;
  notes?: string | null;
}

export interface ExchangePairTotal {
  fromCurrency: string; // the reserve / original currency side
  toCurrency: string; // the foreign / exchanged currency side
  fromAmount: number; // NET original currency sent out (OUT minus reverse IN)
  toAmount: number; // NET exchanged currency received (OUT minus reverse IN)
}

export interface BuildTripLedgerArgs {
  advanceByCurrency: { currency: string; amount: number }[];
  exchangeLogs: ExchangeLogLike[];
  timeline: TimelineDay[] | undefined;
  tripStartDate: string;
}

export interface TripLedger {
  events: LedgerEventWithSnapshot[];
  currencies: string[];
  balances: Record<string, number>;
  /** Aggregated exchange activity, grouped by from→to currency pair. */
  exchanges: ExchangePairTotal[];
}

/**
 * Builds a chronological multi-currency ledger for a trip's reserve cash.
 *
 * Money flow:
 *  - Opening advances (ເງິນແຮ) come IN at trip start, per currency.
 *  - Exchange logs send the original currency OUT and bring the exchanged
 *    currency IN (so a foreign-exchange leaves the original balance lower and
 *    the foreign balance higher).
 *  - Expenses go OUT in their native currency.
 *
 * The running per-currency balance therefore tells you how much of the original
 * currency is left and how much of an exchanged currency remains.
 */
export function buildTripLedger({
  advanceByCurrency,
  exchangeLogs,
  timeline,
  tripStartDate,
}: BuildTripLedgerArgs): TripLedger {
  const evts: LedgerEvent[] = [];

  // 1. Opening advances (IN) at trip start.
  advanceByCurrency.forEach((a) => {
    if (a.amount === 0) return;
    evts.push({
      date: tripStartDate,
      label: `ເງິນແຮທີ່ໄດ້ຮັບ (${a.currency})`,
      kind: "advance",
      deltas: { [a.currency]: a.amount },
    });
  });

  // 2. Exchange logs: from currency out, to currency in.
  exchangeLogs.forEach((log) => {
    const deltas: Record<string, number> = {};
    deltas[log.fromCurrency] = (deltas[log.fromCurrency] ?? 0) - log.fromAmount;
    deltas[log.toCurrency] = (deltas[log.toCurrency] ?? 0) + log.toAmount;
    evts.push({
      date: log.exchangeDate,
      label: log.notes?.trim()
        ? log.notes.trim()
        : `ແລກ ${log.fromCurrency} → ${log.toCurrency}`,
      kind: "exchange",
      deltas,
    });
  });

  // 3. Expenses (OUT) in their native currency.
  (timeline ?? []).forEach((day) => {
    day.expenses.forEach((exp) => {
      evts.push({
        date: exp.expenseDate,
        label: exp.description || "ຄ່າໃຊ້ຈ່າຍ",
        kind: "expense",
        deltas: { [exp.currency]: -exp.amountPaid },
      });
    });
  });

  // Stable chronological order (kind weight keeps advances first on the start date).
  const kindWeight = { advance: 0, exchange: 1, expense: 2 } as const;
  evts.sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    return kindWeight[a.kind] - kindWeight[b.kind];
  });

  // Determine currencies that actually move.
  const curSet = new Set<string>();
  evts.forEach((e) =>
    Object.keys(e.deltas).forEach((c) => {
      if (e.deltas[c] !== 0) curSet.add(c);
    }),
  );
  const currencies = Array.from(curSet).sort((a, b) => {
    // Non-LAK first, then alphabetical, LAK last.
    if (a === "LAK") return 1;
    if (b === "LAK") return -1;
    return a.localeCompare(b);
  });

  // Running balances per currency, attach a snapshot to each event.
  const running: Record<string, number> = {};
  currencies.forEach((c) => {
    running[c] = 0;
  });
  const events: LedgerEventWithSnapshot[] = evts.map((e) => {
    Object.entries(e.deltas).forEach(([c, v]) => {
      running[c] = (running[c] ?? 0) + v;
    });
    return { ...e, snapshot: { ...running } };
  });

  // Aggregate exchange activity into reserve→foreign pairs, netting reverse
  // (IN-direction) exchanges. A normal OUT log sends the reserve currency out
  // and brings foreign currency in; a reverse IN log does the opposite (foreign
  // out, reserve back), so it SUBTRACTS from the net "exchanged from reserve".
  const pairMap = new Map<string, ExchangePairTotal>();
  exchangeLogs.forEach((log) => {
    if (log.fromCurrency === log.toCurrency) return;
    const isReverse = (log.direction ?? "OUT") === "IN";
    // Canonicalise so the reserve currency is always the "from" side.
    const reserveCur = isReverse ? log.toCurrency : log.fromCurrency;
    const foreignCur = isReverse ? log.fromCurrency : log.toCurrency;
    const reserveDelta = isReverse ? -log.toAmount : log.fromAmount;
    const foreignDelta = isReverse ? -log.fromAmount : log.toAmount;
    const key = `${reserveCur}→${foreignCur}`;
    const existing = pairMap.get(key);
    if (existing) {
      existing.fromAmount += reserveDelta;
      existing.toAmount += foreignDelta;
    } else {
      pairMap.set(key, {
        fromCurrency: reserveCur,
        toCurrency: foreignCur,
        fromAmount: reserveDelta,
        toAmount: foreignDelta,
      });
    }
  });

  // Drop pairs that fully net out to zero in both directions (everything that
  // was exchanged was later exchanged back), so the summary stays meaningful.
  const exchanges = Array.from(pairMap.values()).filter(
    (p) => Math.abs(p.fromAmount) > 0.0001 || Math.abs(p.toAmount) > 0.0001,
  );

  return {
    events,
    currencies,
    balances: { ...running },
    exchanges,
  };
}
