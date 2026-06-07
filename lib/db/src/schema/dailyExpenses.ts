import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const dailyExpensesTable = pgTable("daily_expenses", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id").notNull(),
  categoryId: integer("category_id"),
  expenseDate: date("expense_date", { mode: "string" }).notNull(),
  description: text("description").notNull().default(""),
  amountPaid: doublePrecision("amount_paid").notNull().default(0),
  currency: text("currency").notNull().default("LAK"),
  exchangeRate: doublePrecision("exchange_rate").notNull().default(1),
  amountLak: doublePrecision("amount_lak").notNull().default(0),
  budgetAmount: doublePrecision("budget_amount"),
  isNoBill: boolean("is_no_bill").notNull().default(false),
  remark: text("remark"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertDailyExpenseSchema = createInsertSchema(
  dailyExpensesTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDailyExpense = z.infer<typeof insertDailyExpenseSchema>;
export type DailyExpense = typeof dailyExpensesTable.$inferSelect;
