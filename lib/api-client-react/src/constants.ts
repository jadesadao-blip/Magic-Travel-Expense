export const BUDGET_CURRENCIES = ["LAK", "USD", "CNY", "VND"] as const;
export type BudgetCurrency = (typeof BUDGET_CURRENCIES)[number];

export const EXCHANGE_RATE_CURRENCIES = [
  "USD",
  "CNY",
  "VND",
  "THB",
  "EUR",
  "JPY",
  "KRW",
  "SGD",
] as const;
export type ExchangeRateCurrency = (typeof EXCHANGE_RATE_CURRENCIES)[number];

export const BASE_CURRENCIES = ["LAK", ...EXCHANGE_RATE_CURRENCIES] as const;
export type BaseCurrency = (typeof BASE_CURRENCIES)[number];
