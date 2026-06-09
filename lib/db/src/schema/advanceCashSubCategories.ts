import {
  pgTable,
  serial,
  text,
  boolean,
  timestamp,
} from "drizzle-orm/pg-core";

export const advanceCashSubCategoriesTable = pgTable(
  "advance_cash_sub_categories",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export type AdvanceCashSubCategory =
  typeof advanceCashSubCategoriesTable.$inferSelect;
export type InsertAdvanceCashSubCategory =
  typeof advanceCashSubCategoriesTable.$inferInsert;
