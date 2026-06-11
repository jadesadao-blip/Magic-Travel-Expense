import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  date,
  timestamp,
  index,
  jsonb,
} from "drizzle-orm/pg-core";

import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { tripsTable } from "./trips";
import { usersTable } from "./users";
import { budgetCategoriesTable } from "./budgetCategories";
import { advanceCashSubCategoriesTable } from "./advanceCashSubCategories";

export const dailyExpensesTable = pgTable(
  "daily_expenses",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    categoryId: integer("category_id").references(
      () => budgetCategoriesTable.id,
      { onDelete: "set null" },
    ),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    description: text("description").notNull().default(""),
    amountPaid: doublePrecision("amount_paid").notNull().default(0),
    currency: text("currency").notNull().default("LAK"),
    exchangeRate: doublePrecision("exchange_rate").notNull().default(1),
    amountLak: doublePrecision("amount_lak").notNull().default(0),
    budgetAmount: doublePrecision("budget_amount"),
    advanceCashSubCategoryId: integer("advance_cash_sub_category_id").references(
      () => advanceCashSubCategoriesTable.id,
      { onDelete: "set null" },
    ),
    roomType: text("room_type"),
    roomOccupants: jsonb("room_occupants").$type<{ userId: number | null; userName: string }[]>(),
    splitMethod: text("split_method").default("PROPORTIONAL"),
    splitDetails: jsonb("split_details").$type<{ userId: number | null; userName: string; allocatedRate: number; allocatedAmountLak: number }[]>(),
    isNoBill: boolean("is_no_bill").notNull().default(false),
    remark: text("remark"),
    recordedBy: text("recorded_by"),
    recordedByUserId: integer("recorded_by_user_id").references(
      () => usersTable.id,
    ),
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
    index("daily_expenses_trip_id_idx").on(table.tripId),
    index("daily_expenses_expense_date_idx").on(table.expenseDate),
  ],
);

export const insertDailyExpenseSchema = createInsertSchema(
  dailyExpensesTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDailyExpense = z.infer<typeof insertDailyExpenseSchema>;
export type DailyExpense = typeof dailyExpensesTable.$inferSelect;
