/**
 * Shared default exchange-rate constants used to pre-fill the new-trip forms
 * (employee and external). All rates are expressed as "LAK per 1 unit of the
 * foreign currency" — the same orientation used throughout the app.
 *
 * These are intentionally conservative approximations that get the user
 * into the right ballpark. The form always lets the user override them, and
 * the app will pull the real rate from the exchange log once a trip is live.
 */

export const DEFAULT_USD_RATE = 22000;
export const DEFAULT_CNY_RATE = 3100;
export const DEFAULT_VND_RATE = 0.044;

/**
 * Fallback rates (in LAK) keyed by currency code. Used to pre-populate the
 * exchange-rate inputs when no saved/live rate is available.
 */
export const DEFAULT_EXCHANGE_RATES: Record<string, number> = {
  USD: DEFAULT_USD_RATE,
  CNY: DEFAULT_CNY_RATE,
  VND: DEFAULT_VND_RATE,
  THB: 620,
  EUR: 24000,
  JPY: 145,
  KRW: 16,
  SGD: 16500,
};
