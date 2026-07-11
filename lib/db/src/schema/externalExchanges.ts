import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { tripsTable } from "./trips";

/**
 * Cash-exchange records for external-user trips: "I gave X of currency A and
 * received Y of currency B" while on the road. The rate is always derived
 * (amountGiven / amountReceived), never typed, so it reflects the exchange the
 * traveller actually got. Fully isolated from the employee exchange_logs
 * machinery — external plans have their own currency model.
 */
export const externalExchangesTable = pgTable(
  "external_exchanges",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    fromCurrency: text("from_currency").notNull(),
    amountGiven: doublePrecision("amount_given").notNull(),
    toCurrency: text("to_currency").notNull(),
    amountReceived: doublePrecision("amount_received").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("external_exchanges_trip_id_idx").on(table.tripId)],
);

export const insertExternalExchangeSchema = createInsertSchema(
  externalExchangesTable,
).omit({
  id: true,
  createdAt: true,
});
export type InsertExternalExchange = z.infer<
  typeof insertExternalExchangeSchema
>;
export type ExternalExchange = typeof externalExchangesTable.$inferSelect;
