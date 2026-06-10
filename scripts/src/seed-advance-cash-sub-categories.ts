/**
 * Seed default Advance Cash sub-categories into the DB.
 *
 * Uses upsert-by-name logic: inserts each entry only if a row with that
 * name does not already exist, so re-running on redeploy is always safe.
 *
 * Run: pnpm --filter @workspace/scripts run seed-advance-cash-sub-categories
 */

import { db, advanceCashSubCategoriesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const DEFAULT_SUB_CATEGORIES = [
  "ຄ່າອາຫານ",      // Meals
  "ຄ່າເດີນທາງ",    // Transport
  "ຄ່າຮັບຮອງ",     // VIP / Hospitality
  "ຄ່າລົງທະບຽນ",   // Registration
  "ຄ່າທິບ",        // Tips
  "ຄ່າອື່ນໆ",      // Others
];

async function main() {
  console.log("🌱 Seeding Advance Cash sub-categories…\n");

  for (const name of DEFAULT_SUB_CATEGORIES) {
    const [existing] = await db
      .select({ id: advanceCashSubCategoriesTable.id })
      .from(advanceCashSubCategoriesTable)
      .where(eq(advanceCashSubCategoriesTable.name, name));

    if (existing) {
      console.log(`  ↩  Already exists — skipped: ${name}`);
      continue;
    }

    const [inserted] = await db
      .insert(advanceCashSubCategoriesTable)
      .values({ name, isActive: true })
      .returning({ id: advanceCashSubCategoriesTable.id });

    console.log(`  ✓ Inserted: ${name}  (id=${inserted.id})`);
  }

  console.log("\n🎉 Advance Cash sub-category seed complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
