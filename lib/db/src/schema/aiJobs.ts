import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { tripsTable } from "./trips";

export const aiJobsTable = pgTable(
  "ai_jobs",
  {
    id: serial("id").primaryKey(),
    type: text("type").notNull(),
    tripId: integer("trip_id").references(() => tripsTable.id, {
      onDelete: "set null",
    }),
    requestedBy: integer("requested_by")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("PENDING"),
    inputUrl: text("input_url"),
    result: text("result"),
    errorMsg: text("error_msg"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("ai_jobs_requested_by_idx").on(table.requestedBy),
    index("ai_jobs_status_idx").on(table.status),
  ],
);

export type AiJob = typeof aiJobsTable.$inferSelect;
