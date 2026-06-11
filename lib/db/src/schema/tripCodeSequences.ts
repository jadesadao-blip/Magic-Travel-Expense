import { pgTable, varchar, integer, primaryKey } from "drizzle-orm/pg-core";

export const tripCodeSequencesTable = pgTable(
  "trip_code_sequences",
  {
    countryCode: varchar("country_code", { length: 5 }).notNull(),
    yearCode: varchar("year_code", { length: 2 }).notNull(),
    lastSeq: integer("last_seq").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.countryCode, table.yearCode] })],
);
