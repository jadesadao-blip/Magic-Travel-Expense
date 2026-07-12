/**
 * @workspace/currency — single source of truth for the external-mode currency
 * experience. Maps a destination country code to its local trading currency,
 * provides a built-in default FX rate table (no live API), and exposes small
 * helpers used identically by the web, mobile and API surfaces so the three
 * never drift.
 *
 * Rate orientation is the same used throughout the app: "LAK per 1 unit of the
 * foreign currency". These defaults are conservative ballpark estimates that
 * get the user into the right range — every form keeps the rate editable.
 */

export {
  computeEffectiveRates,
  computeCashBalances,
  toFiniteAmount,
  type EffectiveRate,
  type ExchangeLike,
  type CashExpenseLike,
  type CashBalanceTripLike,
} from "./externalExchange";

/** Base currencies always offered on the external create-trip form. */
export const BASE_CURRENCIES = ["LAK", "USD", "CNY", "THB"] as const;

/**
 * ISO 3166-1 alpha-2 country code (or "EU") → local trading currency.
 * Mirrors the API's COUNTRY_CURRENCY map. Cambodia uses USD (widely accepted).
 */
export const DESTINATION_CURRENCY: Record<string, string> = {
  KH: "USD", // Cambodia — USD widely used
  TH: "THB",
  VN: "VND",
  MM: "MMK",
  CN: "CNY",
  MY: "MYR",
  SG: "SGD",
  IN: "INR",
  JP: "JPY",
  KR: "KRW",
  US: "USD",
  AU: "AUD",
  EU: "EUR",
  RU: "RUB",
  GB: "GBP",
  AE: "AED",
};

/**
 * Built-in default exchange rates, expressed as LAK per 1 unit of the given
 * currency. Used to pre-fill the estimated rate when the user picks a currency.
 * Conservative approximations — always overridable in the UI.
 */
export const DEFAULT_RATE_TABLE: Record<string, number> = {
  LAK: 1,
  USD: 22000,
  CNY: 3050,
  THB: 620,
  VND: 0.87,
  SGD: 16200,
  JPY: 145,
  KRW: 16,
  MYR: 4900,
  INR: 260,
  EUR: 23500,
  GBP: 27500,
  AUD: 14500,
  MMK: 10,
  RUB: 240,
  AED: 6000,
};

/** Display symbols for the currencies offered in external mode. */
export const CURRENCY_SYMBOLS: Record<string, string> = {
  LAK: "₭",
  USD: "$",
  CNY: "¥",
  THB: "฿",
  VND: "₫",
  SGD: "S$",
  JPY: "¥",
  KRW: "₩",
  MYR: "RM",
  INR: "₹",
  EUR: "€",
  GBP: "£",
  AUD: "A$",
  MMK: "K",
  RUB: "₽",
  AED: "AED",
};

/**
 * Resolve a destination country code to its local currency. Domestic trips
 * (null/empty code, or "LA") use LAK. Unknown overseas codes fall back to USD.
 */
export function getDestinationCurrency(
  code: string | null | undefined,
): string {
  if (!code || code === "LA") return "LAK";
  return DESTINATION_CURRENCY[code] ?? "USD";
}

/**
 * Built-in default LAK-per-unit rate for a currency, or 0 when unknown (the
 * caller decides how to treat an unknown currency). LAK is always 1.
 */
export function getDefaultRate(currency: string): number {
  return DEFAULT_RATE_TABLE[currency] ?? 0;
}

/** Display symbol for a currency, falling back to the code itself. */
export function getCurrencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] ?? currency;
}

/**
 * Currency options for the external create-trip form: the base set
 * (LAK/USD/CNY/THB) plus the destination's own currency, de-duplicated and in a
 * stable order (base first, destination appended when not already present).
 */
export function getCurrencyOptions(
  destinationCode: string | null | undefined,
): string[] {
  const opts: string[] = [...BASE_CURRENCIES];
  const dest = getDestinationCurrency(destinationCode);
  if (dest && !opts.includes(dest)) opts.push(dest);
  return opts;
}

/** Time-of-day slots for external expense recording. */
export const TIME_SLOTS = ["morning", "noon", "night"] as const;
export type TimeSlot = (typeof TIME_SLOTS)[number];

/**
 * Strip thousands separators (and any other non-numeric characters) from a
 * display value, returning the raw numeric string suitable for storage and
 * `parseFloat`. Keeps a single decimal point; collapses any extra dots.
 */
export function parseAmountInput(display: string): string {
  const cleaned = (display ?? "").replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned;
  return (
    cleaned.slice(0, firstDot + 1) +
    cleaned.slice(firstDot + 1).replace(/\./g, "")
  );
}

/**
 * Format a raw numeric string for display in an amount input, grouping the
 * integer part with commas as the user types (e.g. "5000000" → "5,000,000").
 * Preserves a trailing dot and decimal digits so typing "5000.5" stays intact.
 * Works for all currencies; the caller stores/submits the raw value from
 * `parseAmountInput`.
 */
export function formatAmountInput(raw: string): string {
  const cleaned = parseAmountInput(raw);
  if (cleaned === "") return "";
  const firstDot = cleaned.indexOf(".");
  const intDigits = firstDot === -1 ? cleaned : cleaned.slice(0, firstDot);
  const decDigits = firstDot === -1 ? "" : cleaned.slice(firstDot + 1);
  const intFormatted = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (firstDot === -1) return intFormatted;
  return `${intFormatted}.${decDigits}`;
}
