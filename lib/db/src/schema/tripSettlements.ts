import {
  pgTable,
  serial,
  integer,
  text,
  doublePrecision,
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
  },
  (table) => [
    index("trip_settlements_trip_id_idx").on(table.tripId),
  ],
);

export type TripSettlement = typeof tripSettlementsTable.$inferSelect;
