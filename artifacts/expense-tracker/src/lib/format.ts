const CURRENCY_SYMBOLS: Record<string, string> = {
  LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
  SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
};

const ZERO_DECIMAL_CURRENCIES = new Set(["LAK", "VND", "KRW", "JPY"]);

export function getCurrencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] ?? currency;
}

export function currencyDecimals(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2;
}

/**
 * Format a numeric amount with thousand separators and currency-appropriate
 * decimals, WITHOUT a currency symbol.
 * e.g. (131607451, "VND") -> "131,607,451"; (5000, "USD") -> "5,000.00"
 */
export function formatAmount(amount: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(amount) ? amount : 0);
}

/**
 * Format a numeric amount with its currency symbol prefixed.
 * e.g. (1100020000000, "LAK") -> "₭1,100,020,000,000"; (5000, "USD") -> "$5,000.00"
 */
export function formatCurrency(amount: number, currency: string): string {
  return `${getCurrencySymbol(currency)}${formatAmount(amount, currency)}`;
}

// ── Number INPUT helpers (format-as-you-type) ────────────────────────────────
// Input state stores the RAW string (digits + optional dot); the displayed
// value is run through formatNumberInput so the user sees commas while typing.

/** Strip commas (and any non numeric/dot chars) from a displayed value → raw string. */
export function parseNumberInput(display: string): string {
  if (!display) return "";
  return display.replace(/[^\d.]/g, "");
}

/**
 * Format a raw input string with thousand separators, preserving a trailing
 * dot and the decimals the user is actively typing.
 * e.g. "131607451" -> "131,607,451"; "5000." -> "5,000."; "0.0036" -> "0.0036"
 */
export function formatNumberInput(raw: string): string {
  if (raw === "" || raw == null) return "";
  const cleaned = parseNumberInput(raw);
  if (cleaned === "") return "";
  const dotIdx = cleaned.indexOf(".");
  const intPart = dotIdx === -1 ? cleaned : cleaned.slice(0, dotIdx);
  const decPart = dotIdx === -1 ? "" : cleaned.slice(dotIdx + 1).replace(/\./g, "");
  const groupedInt = (intPart || "0")
    .replace(/^0+(?=\d)/, "")
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return dotIdx === -1 ? groupedInt : `${groupedInt}.${decPart}`;
}
