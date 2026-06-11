import { pgTable, serial, text, integer, doublePrecision, unique } from "drizzle-orm/pg-core";

export const overseasAllowancesTable = pgTable(
  "overseas_allowances",
  {
    id: serial("id").primaryKey(),
    country: text("country").notNull(),
    countryCode: text("country_code").notNull().default(""),
    level: integer("level").notNull(),
    mealRate: doublePrecision("meal_rate").notNull().default(0),
    accommodationRate: doublePrecision("accommodation_rate").notNull().default(0),
    transportRate: doublePrecision("transport_rate").notNull().default(0),
    notes: text("notes"),
  },
  (t) => [unique("overseas_allowances_code_level").on(t.countryCode, t.level)],
);

export type OverseasAllowance = typeof overseasAllowancesTable.$inferSelect;
export type InsertOverseasAllowance = typeof overseasAllowancesTable.$inferInsert;
