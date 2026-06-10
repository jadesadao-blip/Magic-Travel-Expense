/**
 * Seed the Corporate Allowance Matrix:
 *   0. Cleanup: remove stale level_number=0 rows left by initial migrations.
 *   1. Domestic: Upsert employee_levels (levelNumber 1-8) with meal + hotel rates in LAK.
 *   2. Overseas: Upsert overseas_allowances (13 countries × levels 1-8) with meal rates in USD.
 *
 * Idempotent: safe to re-run on every redeploy.
 * Run: pnpm --filter @workspace/scripts run seed-allowances
 */

import { db, employeeLevelsTable, overseasAllowancesTable, usersTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

// ── Domestic (LAK) ────────────────────────────────────────────────────────────
const DOMESTIC = [
  { levelNumber: 1, levelName: "ຜູ້ຊ່ວຍ/ຂັບລົດ (Assistant/Driver)",  mealRate: 200_000, hotelRate: 450_000 },
  { levelNumber: 2, levelName: "ຜູ້ຊ່ຽວຊານຈູນຽ (Junior Officer)",    mealRate: 250_000, hotelRate: 450_000 },
  { levelNumber: 3, levelName: "ຜູ້ຊ່ຽວຊານ (Senior Officer)",         mealRate: 300_000, hotelRate: 500_000 },
  { levelNumber: 4, levelName: "ຜູ້ຈັດການ (Manager)",                  mealRate: 350_000, hotelRate: 600_000 },
  { levelNumber: 5, levelName: "ຫົວໜ້າພະແນກ (Head of Dept)",          mealRate: 400_000, hotelRate: 600_000 },
  { levelNumber: 6, levelName: "ຜູ້ອຳນວຍການ (Director)",              mealRate: 450_000, hotelRate: 750_000 },
  { levelNumber: 7, levelName: "ຮອງປະທານ (Vice-President)",            mealRate: 550_000, hotelRate: 850_000 },
  { levelNumber: 8, levelName: "ທ່ານປະທານ (The President)",            mealRate: 600_000, hotelRate: 1_080_000 },
] as const;

// ── Overseas (USD — meal only; hotel is manual input) ─────────────────────────
type OverseasEntry = { country: string; rates: Record<number, number> };
const OVERSEAS: OverseasEntry[] = [
  {
    country: "ກຳປູເຈຍ (Cambodia)",
    rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80, 7: 90, 8: 100 },
  },
  {
    country: "ໄທ (Thailand)",
    rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80, 7: 90, 8: 110 },
  },
  {
    country: "ຫວຽດນາມ (Vietnam)",
    rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80, 7: 90, 8: 100 },
  },
  {
    country: "ມຽນມາ (Myanmar)",
    rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80, 7: 90, 8: 110 },
  },
  {
    country: "ຈີນ/ຮົງກົງ (China/HK)",
    rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90, 7: 100, 8: 120 },
  },
  {
    country: "ມາເລເຊຍ/ອິນໂດ (Malaysia/Indonesia)",
    rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90, 7: 100, 8: 120 },
  },
  {
    country: "ສິງກະໂປ (Singapore)",
    rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90, 7: 100, 8: 120 },
  },
  {
    country: "ອິນເດຍ (India)",
    rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80, 7: 90, 8: 100 },
  },
  {
    country: "ຍີ່ປຸ່ນ (Japan)",
    rates: { 1: 70, 2: 90, 3: 90, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 },
  },
  {
    country: "ເກົາຫຼີໃຕ້ (South Korea)",
    rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90, 7: 100, 8: 120 },
  },
  {
    country: "ອາເມລິກາ (America)",
    rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 },
  },
  {
    country: "ອົດສະຕຣາລີ/NZ (Australia/NZ)",
    rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 },
  },
  {
    country: "ຢູໂລບ (Europe)",
    rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 },
  },
];

/**
 * Remove legacy level_number=0 rows left by initial migrations.
 * Safely nullifies any user links first so the FK constraint doesn't block deletion.
 */
export async function cleanupStaleLevels() {
  const staleRows = await db
    .select({ id: employeeLevelsTable.id })
    .from(employeeLevelsTable)
    .where(eq(employeeLevelsTable.levelNumber, 0));

  if (staleRows.length === 0) return;

  const staleIds = staleRows.map((r) => r.id);
  await db
    .update(usersTable)
    .set({ employeeLevelId: null })
    .where(inArray(usersTable.employeeLevelId, staleIds));

  await db
    .delete(employeeLevelsTable)
    .where(inArray(employeeLevelsTable.id, staleIds));

  console.log(`  🧹 Removed ${staleRows.length} stale level_number=0 rows (users nullified)`);
}

async function seedDomestic() {
  console.log("\n📍 Domestic Allowances (employee_levels):\n");
  for (const d of DOMESTIC) {
    const [existing] = await db
      .select()
      .from(employeeLevelsTable)
      .where(eq(employeeLevelsTable.levelNumber, d.levelNumber));

    if (existing) {
      await db
        .update(employeeLevelsTable)
        .set({ levelName: d.levelName, perDiemRate: d.mealRate, accommodationRate: d.hotelRate })
        .where(eq(employeeLevelsTable.id, existing.id));
      console.log(`  ✓ Updated Lvl ${d.levelNumber}: ${d.levelName}`);
    } else {
      await db.insert(employeeLevelsTable).values({
        levelNumber: d.levelNumber,
        levelName: d.levelName,
        perDiemRate: d.mealRate,
        accommodationRate: d.hotelRate,
      });
      console.log(`  ✓ Inserted Lvl ${d.levelNumber}: ${d.levelName}`);
    }
  }
}

async function seedOverseas() {
  console.log("\n🌏 Overseas Allowances (overseas_allowances):\n");
  let inserted = 0;
  let updated = 0;

  for (const entry of OVERSEAS) {
    for (const [lvlStr, mealRate] of Object.entries(entry.rates)) {
      const level = Number(lvlStr);

      // TRUE upsert — overseas_allowances has a unique constraint on (country, level)
      await db
        .insert(overseasAllowancesTable)
        .values({ country: entry.country, level, mealRate })
        .onConflictDoUpdate({
          target: [overseasAllowancesTable.country, overseasAllowancesTable.level],
          set: { mealRate },
        });

      // Count for logging (select after to see if it was an insert or update)
      inserted++;
    }
    console.log(`  ✓ ${entry.country}`);
  }
  console.log(`\n  Upserted: ${inserted} rows`);
}

async function main() {
  console.log("🌱 Seeding Corporate Allowance Matrix…");
  await cleanupStaleLevels();
  await seedDomestic();
  await seedOverseas();
  console.log("\n🎉 Allowance seed complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
