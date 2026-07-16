/**
 * Default exchange-rate constants used to pre-fill the new-trip form.
 * All rates are expressed as "LAK per 1 unit of the foreign currency" — the
 * same orientation used throughout the app.
 *
 * Kept in lockstep with the web app's
 * artifacts/expense-tracker/src/constants/exchangeRates.ts.
 */

export const DEFAULT_USD_RATE = 22000;

/**
 * Fallback rates (in LAK) keyed by currency code. Used to pre-populate the
 * exchange-rate inputs when no saved rate is available.
 */
export const DEFAULT_EXCHANGE_RATES: Record<string, number> = {
  USD: DEFAULT_USD_RATE,
  CNY: 3100,
  VND: 0.044,
  THB: 620,
  EUR: 24000,
  JPY: 145,
  KRW: 16,
  SGD: 16500,
};
