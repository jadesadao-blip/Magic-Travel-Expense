import {
  pgTable,
  integer,
  varchar,
  timestamp,
  primaryKey,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { tripsTable } from "./trips";
import { usersTable } from "./users";

export const tripCollaboratorsTable = pgTable(
  "trip_collaborators",
  {
    tripId: integer("trip_id")
      .notNull()
      .references(() => tripsTable.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 10 }).notNull().default("EDITOR"),
    invitedBy: integer("invited_by").references(() => usersTable.id),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tripId, table.userId] }),
    check(
      "trip_collaborators_role_check",
      sql`${table.role} IN ('OWNER', 'EDITOR', 'VIEWER')`,
    ),
  ],
);

export type TripCollaborator = typeof tripCollaboratorsTable.$inferSelect;
export type InsertTripCollaborator =
  typeof tripCollaboratorsTable.$inferInsert;
