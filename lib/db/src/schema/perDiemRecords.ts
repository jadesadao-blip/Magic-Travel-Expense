import {
  pgTable,
  serial,
  integer,
  text,
  date,
  doublePrecision,
  boolean,
  timestamp,
  numeric,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { tripsTable } from "./trips";
import { usersTable } from "./users";

export const perDiemRecordsTable = pgTable(
  "per_diem_records",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => usersTable.id, { onDelete: "set null" }),
    userName: text("user_name").notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    rateUsed: doublePrecision("rate_used").notNull().default(0),
    rateSource: text("rate_source").notNull().default("EMPLOYEE_LEVEL"),
    amountLak: doublePrecision("amount_lak").notNull().default(0),
    isHalfDay: boolean("is_half_day").notNull().default(false),
    accommodationRateHint: doublePrecision("accommodation_rate_hint").notNull().default(0),
    transportRateHint: doublePrecision("transport_rate_hint").notNull().default(0),
    multiplier: numeric("multiplier", { precision: 4, scale: 2 }).notNull().default("1.00"),
    ruleApplied: text("rule_applied"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("per_diem_records_trip_user_date").on(table.tripId, table.userId, table.expenseDate),
    index("per_diem_records_trip_id_idx").on(table.tripId),
  ],
);

export type PerDiemRecord = typeof perDiemRecordsTable.$inferSelect;
export type InsertPerDiemRecord = typeof perDiemRecordsTable.$inferInsert;
