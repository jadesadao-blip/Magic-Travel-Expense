import {
  pgTable,
  serial,
  text,
  integer,
  date,
  jsonb,
  timestamp,
  boolean,
  index,
  doublePrecision,
  varchar,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export type TripExchangeRate = { currency: string; rate: number };
/** Per-currency cash-brought entry on external trips (amount in `currency`). */
export type TripCashAmount = { currency: string; amount: number };
export type TripParticipant = {
  userId: number | null;
  userName: string;
  role: string;
  accommodationRate: number;
  accommodationRateUsd?: number | null;
  levelNumber?: number | null;
  perDiemRate?: number | null;
  isExternalGuest?: boolean | null;
  nickName?: string | null;
  gender?: string | null;
};

export const tripsTable = pgTable(
  "trips",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id").notNull(),
    tripName: text("trip_name").notNull(),
    destination: text("destination"),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    baseCurrency: text("base_currency").notNull().default("LAK"),
    status: text("status").notNull().default("DRAFT"),
    exchangeRates: jsonb("exchange_rates")
      .$type<TripExchangeRate[]>()
      .notNull()
      .default([]),
    participants: jsonb("participants").$type<TripParticipant[]>(),
    approverId: integer("approver_id").references(() => usersTable.id, { onDelete: "set null" }),
    advanceAmount: doublePrecision("advance_amount").notNull().default(0),
    noBillLimitLak: doublePrecision("no_bill_limit_lak"),
    // External-mode only: total cash the traveller physically brought on the
    // trip (ຈຳນວນເງິນທັງໝົດທີ່ເອົາໄປ). Nullable — never set for employee trips.
    totalCash: doublePrecision("total_cash"),
    // External-mode only: per-currency breakdown of the cash brought, e.g.
    // [{ currency: "USD", amount: 500 }, { currency: "THB", amount: 2000 }].
    // totalCash stays the derived LAK-equivalent of this breakdown (converted
    // with the trip's rates at write time). Null when never set / legacy trips.
    cashAmounts: jsonb("cash_amounts").$type<TripCashAmount[]>(),
    // External-mode only: per-currency credit-card spending limit, mirroring
    // cashAmounts. Null when the plan has no credit card.
    creditCardAmounts: jsonb("credit_card_amounts").$type<TripCashAmount[]>(),
    // Derived LAK-equivalent of creditCardAmounts (same write-time conversion
    // contract as totalCash/cashAmounts). Null when no credit card.
    totalCredit: doublePrecision("total_credit"),
    planEdited: boolean("plan_edited").notNull().default(false),
    perDiemEnabled: boolean("per_diem_enabled").notNull().default(true),
    projectCode: varchar("project_code", { length: 20 }).unique(),
    rejectionNote: text("rejection_note"),
    startReminderSentAt: timestamp("start_reminder_sent_at", {
      withTimezone: true,
    }),
    endReminderSentAt: timestamp("end_reminder_sent_at", {
      withTimezone: true,
    }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: integer("deleted_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("trips_owner_id_status_idx").on(table.ownerId, table.status),
    index("trips_start_date_idx").on(table.startDate),
  ],
);

export const insertTripSchema = createInsertSchema(tripsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTrip = z.infer<typeof insertTripSchema>;
export type Trip = typeof tripsTable.$inferSelect;
