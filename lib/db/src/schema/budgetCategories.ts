import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { tripsTable } from "./trips";
import { usersTable } from "./users";

export const budgetCategoriesTable = pgTable(
  "budget_categories",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    categoryName: text("category_name").notNull(),
    subItem: text("sub_item"),
    // Stable owner of a per-person budget row (per-diem / flight / visa). Stored
    // at plan time by resolving the sub-item name against the trip's
    // participants. Read-time attribution matches auto per-diem expenses to
    // their row by this id, so a traveller rename never breaks the match (the
    // name snapshot in sub_item can drift; the id cannot). Null for shared rows
    // (accommodation, section headers) and legacy rows created before this
    // column existed, which fall back to name matching.
    participantUserId: integer("participant_user_id").references(
      () => usersTable.id,
      { onDelete: "set null" },
    ),
    allocatedAmount: doublePrecision("allocated_amount").notNull().default(0),
    currency: text("currency").notNull().default("LAK"),
    rateSnapshot: doublePrecision("rate_snapshot").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("budget_categories_trip_id_idx").on(table.tripId)],
);

export const insertBudgetCategorySchema = createInsertSchema(
  budgetCategoriesTable,
).omit({ id: true, createdAt: true });
export type InsertBudgetCategory = z.infer<typeof insertBudgetCategorySchema>;
export type BudgetCategory = typeof budgetCategoriesTable.$inferSelect;
