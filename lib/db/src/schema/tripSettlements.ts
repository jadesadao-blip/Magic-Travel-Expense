import {
  pgTable,
  serial,
  integer,
  text,
  varchar,
  doublePrecision,
  numeric,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { tripsTable } from "./trips";
import { usersTable } from "./users";

export const tripSettlementsTable = pgTable(
  "trip_settlements",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .unique()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    actualTotalLak: doublePrecision("actual_total_lak").notNull(),
    advanceAmountLak: doublePrecision("advance_amount_lak").notNull(),
    settlementAmount: doublePrecision("settlement_amount").notNull(),
    settlementFormula: text("settlement_formula"),
    paymentMethod: text("payment_method").notNull().default("OTHER"),
    bankReference: text("bank_reference"),
    paymentNote: text("payment_note"),
    settledById: integer("settled_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Multi-currency settlement fields
    advanceUsd: numeric("advance_usd", { precision: 15, scale: 2 }),
    exchangedUsd: numeric("exchanged_usd", { precision: 15, scale: 2 }),
    remainingUsd: numeric("remaining_usd", { precision: 15, scale: 2 }),
    advanceFcy: numeric("advance_fcy", { precision: 15, scale: 2 }),
    spentFcy: numeric("spent_fcy", { precision: 15, scale: 2 }),
    remainingFcy: numeric("remaining_fcy", { precision: 15, scale: 2 }),
    returnedFcyAsUsd: numeric("returned_fcy_as_usd", { precision: 15, scale: 2 }),
    returnedUsd: numeric("returned_usd", { precision: 15, scale: 2 }),
    returnedFcy: numeric("returned_fcy", { precision: 15, scale: 2 }),
    fcyCode: varchar("fcy_code", { length: 5 }),
    closingRate: numeric("closing_rate", { precision: 15, scale: 4 }),
    netExpenseUsd: numeric("net_expense_usd", { precision: 15, scale: 2 }),
  },
  (table) => [
    index("trip_settlements_trip_id_idx").on(table.tripId),
  ],
);

export type TripSettlement = typeof tripSettlementsTable.$inferSelect;
