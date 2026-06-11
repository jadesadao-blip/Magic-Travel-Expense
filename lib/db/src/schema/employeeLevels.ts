import { pgTable, serial, text, doublePrecision, integer } from "drizzle-orm/pg-core";

export const employeeLevelsTable = pgTable("employee_levels", {
  id: serial("id").primaryKey(),
  levelName: text("level_name").notNull(),
  levelNumber: integer("level_number").notNull().default(0),
  perDiemRate: doublePrecision("per_diem_rate").notNull().default(0),
  accommodationRate: doublePrecision("accommodation_rate").notNull().default(0),
  roomType: text("room_type").notNull().default("SHARED_BY_GENDER"),
});

export type EmployeeLevel = typeof employeeLevelsTable.$inferSelect;
