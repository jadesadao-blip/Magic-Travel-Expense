type RateEntry = { currency: string; rate: number };
type LogEntry = {
  fromCurrency: string;
  toCurrency: string;
  fromAmount: number;
  toAmount: number;
};

/**
 * Builds a map of currency → LAK-per-unit rate from the trip's configured
 * exchange rates plus any currencies that appear in its exchange log.
 *
 * Trip exchange rates are stored directly as "1 [currency] = rate LAK". For a
 * currency that only exists in the exchange log (e.g. VND after a USD→VND
 * exchange), the LAK rate is derived from its counterpart's known LAK rate:
 *   lakRate(toCurrency) = (fromAmount × lakRate(fromCurrency)) / toAmount
 * The most-recent log wins (logs arrive most-recent-first); a few passes let
 * chained derivations resolve.
 */
export function buildCurrencyRates(
  exchangeRates: RateEntry[],
  exchangeLogs: LogEntry[],
): Map<string, number> {
  const rates = new Map<string, number>([["LAK", 1]]);
  // Currencies whose LAK rate is configured/authoritative ("1 cur = rate LAK")
  // must never be overwritten by a log-derived rate.
  const configured = new Set<string>(["LAK"]);
  for (const r of exchangeRates) {
    if (r.rate > 0) {
      rates.set(r.currency, r.rate);
      configured.add(r.currency);
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const log of exchangeLogs) {
      const { fromCurrency, toCurrency, fromAmount, toAmount } = log;
      if (!(fromAmount > 0) || !(toAmount > 0)) continue;
      if (!rates.has(toCurrency) && rates.has(fromCurrency)) {
        rates.set(toCurrency, (fromAmount * (rates.get(fromCurrency) as number)) / toAmount);
      }
      if (!rates.has(fromCurrency) && rates.has(toCurrency)) {
        rates.set(fromCurrency, (toAmount * (rates.get(toCurrency) as number)) / fromAmount);
      }
    }
  }

  // Final step: replace each log-derived rate with the WEIGHTED AVERAGE rate
  // across ALL logs for that currency pair, rather than the first log that
  // happened to resolve it. For a pair fromCurrency→toCurrency the per-unit
  // LAK rate of the derived side is anchored to the known counterpart:
  //   lakRate(toCurrency)   = lakRate(fromCurrency) × ΣfromAmount / ΣtoAmount
  //   lakRate(fromCurrency) = lakRate(toCurrency)   × ΣtoAmount   / ΣfromAmount
  // Using the summed amounts is exactly the volume-weighted average of the
  // individual logs, so the Add Expense modal reflects the blended rate.
  const pairSums = new Map<string, { fromCurrency: string; toCurrency: string; from: number; to: number }>();
  for (const log of exchangeLogs) {
    const { fromCurrency, toCurrency, fromAmount, toAmount } = log;
    if (!(fromAmount > 0) || !(toAmount > 0)) continue;
    const key = `${fromCurrency}>${toCurrency}`;
    const acc = pairSums.get(key) ?? { fromCurrency, toCurrency, from: 0, to: 0 };
    acc.from += fromAmount;
    acc.to += toAmount;
    pairSums.set(key, acc);
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const { fromCurrency, toCurrency, from, to } of pairSums.values()) {
      if (rates.has(fromCurrency) && !configured.has(toCurrency)) {
        rates.set(toCurrency, ((rates.get(fromCurrency) as number) * from) / to);
      }
      if (rates.has(toCurrency) && !configured.has(fromCurrency)) {
        rates.set(fromCurrency, ((rates.get(toCurrency) as number) * to) / from);
      }
    }
  }
  return rates;
}

/**
 * The currencies a user may pick when adding an expense: LAK, the trip base
 * currency, every configured exchange-rate currency, and every currency that
 * appears in the trip's exchange log — but only those for which a LAK rate is
 * actually known/derivable. A currency without a resolvable rate is excluded so
 * we never silently fall back to a 1:1 LAK conversion and corrupt totals.
 */
export function availableCurrencies(
  baseCurrency: string,
  exchangeRates: RateEntry[],
  exchangeLogs: LogEntry[],
): string[] {
  const rates = buildCurrencyRates(exchangeRates, exchangeLogs);
  const set = new Set<string>(["LAK"]);
  if (rates.has(baseCurrency)) set.add(baseCurrency);
  exchangeRates.forEach((r) => {
    if (rates.has(r.currency)) set.add(r.currency);
  });
  exchangeLogs.forEach((l) => {
    if (rates.has(l.fromCurrency)) set.add(l.fromCurrency);
    if (rates.has(l.toCurrency)) set.add(l.toCurrency);
  });
  return Array.from(set);
}
