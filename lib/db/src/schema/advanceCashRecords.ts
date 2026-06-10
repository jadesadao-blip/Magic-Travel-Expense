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

export const advanceCashRecordsTable = pgTable(
  "advance_cash_records",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    amount: doublePrecision("amount").notNull(),
    currency: text("currency").notNull(),
    exchangeRate: doublePrecision("exchange_rate").notNull().default(1),
    amountLak: doublePrecision("amount_lak").notNull(),
    givenById: integer("given_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    givenAt: timestamp("given_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("advance_cash_records_trip_id_idx").on(table.tripId),
  ],
);

export type AdvanceCashRecord = typeof advanceCashRecordsTable.$inferSelect;
