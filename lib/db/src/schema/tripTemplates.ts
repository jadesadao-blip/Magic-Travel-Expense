import { pgTable, serial, text, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type TemplateCategory = {
  categoryName: string;
  allocatedAmount: number;
};

export const tripTemplatesTable = pgTable("trip_templates", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  baseCurrency: text("base_currency").notNull().default("LAK"),
  categories: jsonb("categories")
    .$type<TemplateCategory[]>()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertTripTemplateSchema = createInsertSchema(
  tripTemplatesTable,
).omit({ id: true, createdAt: true });
export type InsertTripTemplate = z.infer<typeof insertTripTemplateSchema>;
export type TripTemplate = typeof tripTemplatesTable.$inferSelect;
