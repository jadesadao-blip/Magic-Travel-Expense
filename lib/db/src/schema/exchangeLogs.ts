import {
  pgTable,
  serial,
  integer,
  text,
  varchar,
  doublePrecision,
  date,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { tripsTable } from "./trips";

export const exchangeLogsTable = pgTable(
  "exchange_logs",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    direction: varchar("direction", { length: 3 }).notNull().default("OUT"),
    exchangeDate: date("exchange_date", { mode: "string" }).notNull(),
    fromCurrency: text("from_currency").notNull(),
    fromAmount: doublePrecision("from_amount").notNull(),
    toCurrency: text("to_currency").notNull(),
    toAmount: doublePrecision("to_amount").notNull(),
    exchangeRate: doublePrecision("exchange_rate").notNull(),
    receiptUrl: text("receipt_url"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("exchange_logs_trip_id_idx").on(table.tripId),
    index("exchange_logs_date_idx").on(table.exchangeDate),
  ],
);

export const CreateExchangeLogBody = z.object({
  direction: z.enum(["OUT", "IN"]).default("OUT"),
  exchangeDate: z.string().min(1),
  fromCurrency: z.string().min(1),
  fromAmount: z.number().positive(),
  toCurrency: z.string().min(1),
  toAmount: z.number().positive(),
  exchangeRate: z.number().positive(),
  receiptUrl: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export type ExchangeLog = typeof exchangeLogsTable.$inferSelect;
export type CreateExchangeLogInput = z.infer<typeof CreateExchangeLogBody>;
