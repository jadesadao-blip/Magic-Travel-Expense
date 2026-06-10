import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";

export const masterCategoriesTable = pgTable("master_categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  displayOrder: integer("display_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  suggestionsMode: text("suggestions_mode").notNull().default("text"),
  subItemSuggestions: jsonb("sub_item_suggestions")
    .$type<string[]>()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type MasterCategory = typeof masterCategoriesTable.$inferSelect;
export type InsertMasterCategory = typeof masterCategoriesTable.$inferInsert;
