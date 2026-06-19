import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "@workspace/db";
import path from "path";
import { logger } from "./logger";

export async function runMigrations(): Promise<void> {
  const migrationsFolder = path.join(__dirname, "drizzle");

  logger.info({ migrationsFolder }, "Running database migrations");

  await migrate(db, { migrationsFolder });

  logger.info("Database migrations applied successfully");
}
