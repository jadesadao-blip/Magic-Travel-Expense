import {
  pgTable,
  serial,
  integer,
  text,
  jsonb,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export type ExportFilters = {
  from: string | null;
  to: string | null;
  statuses: string[];
};

export type ExportFormat = "EXCEL" | "PDF";

export const exportLogsTable = pgTable(
  "export_logs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    exportedAt: timestamp("exported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    filters: jsonb("filters").notNull().$type<ExportFilters>(),
    format: text("format").notNull().default("EXCEL").$type<ExportFormat>(),
    tripCount: integer("trip_count").notNull().default(0),
    expenseCount: integer("expense_count").notNull().default(0),
  },
  (table) => [
    index("export_logs_user_id_idx").on(table.userId),
    index("export_logs_exported_at_idx").on(table.exportedAt),
  ],
);

export type ExportLog = typeof exportLogsTable.$inferSelect;
