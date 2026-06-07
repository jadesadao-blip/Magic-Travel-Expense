import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const budgetCategoriesTable = pgTable("budget_categories", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id").notNull(),
  categoryName: text("category_name").notNull(),
  subItem: text("sub_item"),
  allocatedAmount: doublePrecision("allocated_amount").notNull().default(0),
  currency: text("currency").notNull().default("LAK"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertBudgetCategorySchema = createInsertSchema(
  budgetCategoriesTable,
).omit({ id: true, createdAt: true });
export type InsertBudgetCategory = z.infer<typeof insertBudgetCategorySchema>;
export type BudgetCategory = typeof budgetCategoriesTable.$inferSelect;
