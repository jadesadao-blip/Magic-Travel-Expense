import {
  pgTable,
  serial,
  text,
  integer,
  date,
  jsonb,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type TripExchangeRate = { currency: string; rate: number };
export type TripParticipant = {
  userId: number | null;
  userName: string;
  role: string;
  accommodationRate: number;
};

export const tripsTable = pgTable("trips", {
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
  planEdited: boolean("plan_edited").notNull().default(false),
  rejectionNote: text("rejection_note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertTripSchema = createInsertSchema(tripsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTrip = z.infer<typeof insertTripSchema>;
export type Trip = typeof tripsTable.$inferSelect;
