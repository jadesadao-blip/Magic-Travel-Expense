import { pgTable, serial, text, doublePrecision } from "drizzle-orm/pg-core";

export const employeeLevelsTable = pgTable("employee_levels", {
  id: serial("id").primaryKey(),
  levelName: text("level_name").notNull(),
  perDiemRate: doublePrecision("per_diem_rate").notNull().default(0),
  accommodationRate: doublePrecision("accommodation_rate").notNull().default(0),
});

export type EmployeeLevel = typeof employeeLevelsTable.$inferSelect;
