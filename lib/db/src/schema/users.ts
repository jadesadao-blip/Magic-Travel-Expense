import { pgTable, serial, text, timestamp, jsonb, integer, boolean } from "drizzle-orm/pg-core";
import { type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { employeeLevelsTable } from "./employeeLevels";

type DefaultExchangeRate = { currency: string; rate: number };

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull().unique(),
  employeeCode: text("employee_code"),
  fullName: text("full_name").notNull(),
  firstName: text("first_name"),
  lastName: text("last_name"),
  nickName: text("nick_name"),
  email: text("email"),
  role: text("role").notNull().default("EMPLOYEE"),
  department: text("department"),
  position: text("position"),
  phone: text("phone"),
  avatarUrl: text("avatar_url"),
  status: text("status").notNull().default("ACTIVE"),
  needsProfileUpdate: boolean("needs_profile_update").notNull().default(false),
  languagePreference: text("language_preference").default("lo"),
  gender: text("gender").default("UNSPECIFIED"),
  defaultExchangeRates: jsonb("default_exchange_rates").$type<DefaultExchangeRate[]>(),
  employeeLevelId: integer("employee_level_id").references(() => employeeLevelsTable.id),
  managerId: integer("manager_id").references((): AnyPgColumn => usersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
