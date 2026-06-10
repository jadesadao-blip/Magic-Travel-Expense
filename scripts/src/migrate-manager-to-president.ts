import { db, usersTable } from "@workspace/db";
import { sql, eq } from "drizzle-orm";

async function main() {
  const r1 = await db
    .update(usersTable)
    .set({ role: "PRESIDENT" })
    .where(eq(usersTable.role, "MANAGER"))
    .returning({ id: usersTable.id });
  console.log("Migrated rows:", r1.length);

  const [remaining] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(usersTable)
    .where(eq(usersTable.role, "MANAGER"));
  console.log("Remaining MANAGER rows:", remaining.count);

  const [presidents] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(usersTable)
    .where(eq(usersTable.role, "PRESIDENT"));
  console.log("PRESIDENT rows now:", presidents.count);

  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
