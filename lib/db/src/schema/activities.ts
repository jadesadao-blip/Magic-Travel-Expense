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

/**
 * Free-text activities (ກິດຈະກຳ) for external-user trips. External accounts
 * plan their trips around a list of named activities with an optional planned
 * amount instead of the employee budget-category / per-diem model. Kept fully
 * isolated from the employee tables so the employee experience is unaffected.
 */
export const activitiesTable = pgTable(
  "activities",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    plannedAmount: doublePrecision("planned_amount"),
    dayNumber: integer("day_number"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("activities_trip_id_idx").on(table.tripId)],
);

export const insertActivitySchema = createInsertSchema(activitiesTable).omit({
  id: true,
  createdAt: true,
});
export type InsertActivity = z.infer<typeof insertActivitySchema>;
export type Activity = typeof activitiesTable.$inferSelect;
