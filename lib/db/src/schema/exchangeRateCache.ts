import {
  pgTable,
  serial,
  text,
  doublePrecision,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const exchangeRateCacheTable = pgTable(
  "exchange_rate_cache",
  {
    id: serial("id").primaryKey(),
    fromCurrency: text("from_currency").notNull(),
    toCurrency: text("to_currency").notNull(),
    rate: doublePrecision("rate").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("exchange_rate_cache_pair_idx").on(
      table.fromCurrency,
      table.toCurrency,
    ),
  ],
);

export type ExchangeRateCacheEntry = typeof exchangeRateCacheTable.$inferSelect;
