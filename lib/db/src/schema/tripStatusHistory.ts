import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { tripsTable } from "./trips";
import { usersTable } from "./users";

export const tripStatusHistoryTable = pgTable(
  "trip_status_history",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    fromStatus: text("from_status").notNull(),
    toStatus: text("to_status").notNull(),
    changedById: integer("changed_by_id")
      .notNull()
      .references(() => usersTable.id),
    changedByName: text("changed_by_name").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("trip_status_history_trip_id_idx").on(table.tripId),
  ],
);

export type TripStatusHistory = typeof tripStatusHistoryTable.$inferSelect;
