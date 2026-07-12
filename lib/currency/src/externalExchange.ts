/**
 * Canonical external-trip cash-exchange math, shared by the API server
 * (artifacts/api-server/src/routes/external.ts) and the browser e2e suites'
 * stateful mocks (web + mobile external-cash-exchange.spec.ts). Keeping the
 * effective-rate and cash-balance rules in ONE place means a change to the
 * server's exchange math automatically flows into the test mocks — the suites
 * can no longer silently pass against outdated hand-copied math.
 *
 * Rate orientation matches the rest of the app: "LAK per 1 unit".
 */

/** A configured or derived exchange rate: LAK per 1 unit of `currency`. */
export interface EffectiveRate {
  currency: string;
  rate: number;
}

/**
 * Structural shape of a cash-exchange row. `id` orders the replay
 * (oldest-first); amounts may arrive as strings from numeric DB columns.
 */
export interface ExchangeLike {
  id: number;
  fromCurrency: string;
  amountGiven: unknown;
  toCurrency: string;
  amountReceived: unknown;
}

/** Structural shape of an expense row for cash-balance purposes. */
export interface CashExpenseLike {
  paymentMethod?: string | null;
  currency?: string | null;
  amountPaid: unknown;
}

/** Trip fields consulted when computing per-currency cash balances. */
export interface CashBalanceTripLike {
  /** Per-currency cash brought on the trip (preferred, modern shape). */
  cashAmounts?: { currency: string; amount: unknown }[] | null;
  /** Legacy single derived-LAK cash figure (used when cashAmounts is empty). */
  totalCash?: unknown;
  /** The trip's base currency, for converting the legacy totalCash back. */
  baseCurrency?: string | null;
  /** The trip's configured rates (for the legacy totalCash conversion). */
  exchangeRates?: EffectiveRate[] | null;
}

/**
 * Coerce a stored numeric value (possibly a string from a numeric column, or
 * null/malformed) to a finite number, degrading anything else to 0 so a single
 * bad row can never poison a sum with NaN/Infinity.
 */
export function toFiniteAmount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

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
export function computeEffectiveRates(
  configured: EffectiveRate[],
  exchanges: ExchangeLike[],
): EffectiveRate[] {
  const map = new Map<string, number>();
  for (const r of configured) {
    if (Number.isFinite(r.rate) && r.rate > 0) map.set(r.currency, r.rate);
  }
  const sums = new Map<string, { givenLak: number; received: number }>();
  const ordered = [...exchanges].sort((a, b) => a.id - b.id);
  for (const x of ordered) {
    const given = toFiniteAmount(x.amountGiven);
    const received = toFiniteAmount(x.amountReceived);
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
 * Per-currency cash on hand: cash brought − amounts exchanged away + amounts
 * received in exchanges − cash (non-credit) spend. Legacy trips that only
 * carry the single derived-LAK totalCash figure are shown as one base-currency
 * bucket (converted back with the configured base rate) so the balance stays
 * in the currency the traveller thinks in. Returns [] when the plan has no
 * cash configured and no exchanges — a balance list of pure negative spend
 * would only confuse.
 */
export function computeCashBalances(
  trip: CashBalanceTripLike,
  exchanges: ExchangeLike[],
  expenses: CashExpenseLike[],
): { currency: string; amount: number }[] {
  const bal = new Map<string, number>();
  const cashAmounts = trip.cashAmounts ?? [];
  if (cashAmounts.length > 0) {
    for (const c of cashAmounts) {
      bal.set(c.currency, (bal.get(c.currency) ?? 0) + toFiniteAmount(c.amount));
    }
  } else if (toFiniteAmount(trip.totalCash) > 0) {
    const configured = trip.exchangeRates ?? [];
    const baseCurrency = trip.baseCurrency ?? "LAK";
    const baseRate =
      baseCurrency === "LAK"
        ? 1
        : (configured.find((r) => r.currency === baseCurrency)?.rate ?? 0);
    if (baseRate > 0) {
      bal.set(baseCurrency, toFiniteAmount(trip.totalCash) / baseRate);
    } else {
      bal.set("LAK", toFiniteAmount(trip.totalCash));
    }
  }
  if (bal.size === 0 && exchanges.length === 0) return [];
  for (const x of exchanges) {
    bal.set(
      x.fromCurrency,
      (bal.get(x.fromCurrency) ?? 0) - toFiniteAmount(x.amountGiven),
    );
    bal.set(
      x.toCurrency,
      (bal.get(x.toCurrency) ?? 0) + toFiniteAmount(x.amountReceived),
    );
  }
  for (const e of expenses) {
    if ((e.paymentMethod ?? "CASH") === "CREDIT_CARD") continue;
    const cur = e.currency ?? "LAK";
    bal.set(cur, (bal.get(cur) ?? 0) - toFiniteAmount(e.amountPaid));
  }
  return Array.from(bal.entries())
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}
