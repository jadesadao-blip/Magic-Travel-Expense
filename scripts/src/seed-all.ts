/**
 * Master seed — runs all production seeds in the correct dependency order:
 *   1. cleanupStaleLevels  — remove legacy level_number=0 rows (idempotent)
 *   2. Allowance Matrix    — employee_levels (domestic) + overseas_allowances
 *   3. Company Users       — 7 employees including PRESIDENT, linked to levels
 *   4. Advance Cash Sub-categories
 *   5. Flight/visa budget-row participant_user_id healing backfill (idempotent)
 *   6. Per-diem & per-person budget-row participant_user_id healing backfill (idempotent)
 *   7. Per-diem traveller-category healing backfill — re-points auto per-diem
 *      expenses onto each traveller's own budget row (idempotent)
 *   10. Trip creation status-history backfill — inserts the fromStatus===toStatus
 *      creation row for legacy trips with zero history rows (idempotent)
 *
 * Safe to re-run on every republish. All operations are idempotent.
 *
 * Run standalone: pnpm --filter @workspace/scripts run seed-all
 * Called automatically by the production build pipeline (artifact.toml).
 */

import { db, employeeLevelsTable, overseasAllowancesTable, usersTable, advanceCashSubCategoriesTable } from "@workspace/db";
import { eq, inArray, and } from "drizzle-orm";
import { checkMigrateProdCoverage } from "./check-migrate-prod-coverage";
import { backfill as backfillFlightVisaParticipantId } from "./backfill-flight-visa-participant-id";
import { backfill as backfillBudgetRowParticipantId } from "./backfill-budget-row-participant-id";
import { backfill as backfillPerDiemTravellerCategory } from "./backfill-perdiem-traveller-category";
import { backfill as backfillPreTripExpenses } from "./backfill-pretrip-expenses";
import { backfill as backfillOrphanedExpenseCategory } from "./backfill-orphaned-expense-category";
import { backfill as backfillTripCreationHistory } from "./backfill-trip-creation-history";

// ── 1. Stale-row cleanup ───────────────────────────────────────────────────────

async function cleanupStaleLevels() {
  const staleRows = await db
    .select({ id: employeeLevelsTable.id })
    .from(employeeLevelsTable)
    .where(eq(employeeLevelsTable.levelNumber, 0));

  if (staleRows.length === 0) {
    console.log("  ✓ No stale level rows to clean up");
    return;
  }

  const staleIds = staleRows.map((r) => r.id);
  await db
    .update(usersTable)
    .set({ employeeLevelId: null })
    .where(inArray(usersTable.employeeLevelId, staleIds));

  await db
    .delete(employeeLevelsTable)
    .where(inArray(employeeLevelsTable.id, staleIds));

  console.log(`  🧹 Removed ${staleRows.length} stale level_number=0 rows`);
}

// ── 2. Allowance Matrix ────────────────────────────────────────────────────────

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

type OverseasEntry = { country: string; countryCode: string; rates: Record<number, number> };
const OVERSEAS: OverseasEntry[] = [
  { country: "ກຳປູເຈຍ (Cambodia)",              countryCode: "KH",  rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80,  7: 90,  8: 100 } },
  { country: "ໄທ (Thailand)",                   countryCode: "TH",  rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80,  7: 90,  8: 110 } },
  { country: "ຫວຽດນາມ (Vietnam)",               countryCode: "VN",  rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80,  7: 90,  8: 100 } },
  { country: "ມຽນມາ (Myanmar)",                 countryCode: "MM",  rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80,  7: 90,  8: 110 } },
  { country: "ຈີນ/ຮົງກົງ (China/HK)",           countryCode: "CN",  rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90,  7: 100, 8: 120 } },
  { country: "ມາເລເຊຍ/ອິນໂດ (Malaysia/Indonesia)", countryCode: "MY", rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90, 7: 100, 8: 120 } },
  { country: "ສິງກະໂປ (Singapore)",             countryCode: "SG",  rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90,  7: 100, 8: 120 } },
  { country: "ອິນເດຍ (India)",                  countryCode: "IN",  rates: { 1: 50, 2: 60, 3: 60, 4: 70, 5: 70, 6: 80,  7: 90,  8: 100 } },
  { country: "ຍີ່ປຸ່ນ (Japan)",                 countryCode: "JP",  rates: { 1: 70, 2: 90, 3: 90, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ເກົາຫຼີໃຕ້ (South Korea)",         countryCode: "KR",  rates: { 1: 60, 2: 70, 3: 70, 4: 80, 5: 80, 6: 90,  7: 100, 8: 120 } },
  { country: "ອາເມລິກາ (America)",              countryCode: "US",  rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ອົດສະຕຣາລີ/NZ (Australia/NZ)",   countryCode: "AU",  rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ຢູໂລບ (Europe)",                  countryCode: "EU",  rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
];

async function seedAllowances() {
  console.log("\n📍 Domestic Allowances (employee_levels):\n");
  for (const d of DOMESTIC) {
    const [existing] = await db
      .select({ id: employeeLevelsTable.id, levelNumber: employeeLevelsTable.levelNumber })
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

  console.log("\n🌏 Overseas Allowances (overseas_allowances — SELECT then UPDATE/INSERT):\n");
  for (const entry of OVERSEAS) {
    for (const [lvlStr, mealRate] of Object.entries(entry.rates)) {
      const level = Number(lvlStr);
      const [existing] = await db
        .select({ id: overseasAllowancesTable.id })
        .from(overseasAllowancesTable)
        .where(and(
          eq(overseasAllowancesTable.country, entry.country),
          eq(overseasAllowancesTable.level, level),
        ));
      if (existing) {
        await db
          .update(overseasAllowancesTable)
          .set({ mealRate, countryCode: entry.countryCode })
          .where(eq(overseasAllowancesTable.id, existing.id));
      } else {
        await db
          .insert(overseasAllowancesTable)
          .values({ country: entry.country, countryCode: entry.countryCode, level, mealRate });
      }
    }
    console.log(`  ✓ ${entry.country}`);
  }
}

// ── 3. Company Users ───────────────────────────────────────────────────────────

interface CompanyUser {
  fullName: string;
  email: string;
  level: number;
  role: string;
}

const COMPANY_USERS: CompanyUser[] = [
  { fullName: "Mr Pheutsapha Phoummasak",    email: "pheutsapha@company.com",  level: 8, role: "PRESIDENT" },
  { fullName: "Ms Omo Souliya",              email: "omo@company.com",          level: 4, role: "EMPLOYEE"  },
  { fullName: "Ms Mimee Onluexay",           email: "mimee@company.com",        level: 5, role: "EMPLOYEE"  },
  { fullName: "Ms Latdavanh Manivanh",       email: "latdavanh@company.com",    level: 3, role: "EMPLOYEE"  },
  { fullName: "Ms Monekeo Nuansavanh",       email: "monekeo@company.com",      level: 2, role: "EMPLOYEE"  },
  { fullName: "Ms Fongsavanh Keophomma",     email: "fongsavanh@company.com",   level: 3, role: "EMPLOYEE"  },
  { fullName: "Ms Boutthida Saysitthideth",  email: "boutthida@company.com",    level: 4, role: "EMPLOYEE"  },
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/^(mr|ms|mrs|dr)\s+/i, "")
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

async function seedCompanyUsers() {
  console.log("\n👥 Company Users:\n");

  const allLevels = await db
    .select({ id: employeeLevelsTable.id, levelNumber: employeeLevelsTable.levelNumber })
    .from(employeeLevelsTable);
  const levelMap = new Map(allLevels.map((l) => [l.levelNumber, l.id]));

  if (levelMap.size === 0) {
    console.warn("  ⚠️  employee_levels empty — users seeded without level links");
  }

  for (const def of COMPANY_USERS) {
    const slug = slugify(def.fullName);
    const deterministicClerkId = `__provisioned_seed_${slug}`;
    const levelId = levelMap.get(def.level) ?? null;

    console.log(`→ ${def.fullName} [Level ${def.level}, ${def.role}]`);

    const [byClerk] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, deterministicClerkId));

    if (byClerk) {
      await db
        .update(usersTable)
        .set({ fullName: def.fullName, email: def.email, role: def.role, employeeLevelId: levelId, status: "ACTIVE" })
        .where(eq(usersTable.id, byClerk.id));
      console.log(`  ✓ Updated (id=${byClerk.id})`);
      continue;
    }

    const [byEmail] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, def.email));

    if (byEmail) {
      await db
        .update(usersTable)
        .set({ role: def.role, employeeLevelId: levelId, status: "ACTIVE" })
        .where(eq(usersTable.id, byEmail.id));
      console.log(`  ✓ Updated by email (id=${byEmail.id})`);
      continue;
    }

    const [inserted] = await db
      .insert(usersTable)
      .values({ clerkUserId: deterministicClerkId, fullName: def.fullName, email: def.email, role: def.role, status: "ACTIVE", employeeLevelId: levelId })
      .returning();
    const employeeCode = `EMP-${inserted.id.toString().padStart(3, "0")}`;
    await db.update(usersTable).set({ employeeCode }).where(eq(usersTable.id, inserted.id));
    console.log(`  ✓ Created (id=${inserted.id}, code=${employeeCode})`);
  }
}

// ── 4. Advance Cash Sub-categories ────────────────────────────────────────────

const ADVANCE_CASH_SUB_CATEGORIES = [
  "ຄ່າອາຫານ",      // Meals
  "ຄ່າເດີນທາງ",    // Transport
  "ຄ່າຮັບຮອງ",     // VIP / Hospitality
  "ຄ່າລົງທະບຽນ",   // Registration
  "ຄ່າທິບ",        // Tips
  "ຄ່າອື່ນໆ",      // Others
];

async function seedAdvanceCashSubCategories() {
  console.log("\n💰 Advance Cash Sub-categories:\n");

  for (const name of ADVANCE_CASH_SUB_CATEGORIES) {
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
}

// ── Main ───────────────────────────────────────────────────────────────────────

async function main() {
  console.log("═══════════════════════════════════════════════════════");
  console.log("  Production Seed — Magic Travel Expense Manager");
  console.log(`  DATABASE_URL target: ${process.env.DATABASE_URL?.replace(/:\/\/[^@]+@/, "://<credentials>@") ?? "(not set)"}`);
  console.log("═══════════════════════════════════════════════════════\n");

  console.log("🔍 Step 0 — Schema drift check (migrate-prod coverage)");
  checkMigrateProdCoverage();

  console.log("🧹 Step 1/4 — Cleanup stale level data");
  await cleanupStaleLevels();

  console.log("\n📊 Step 2/4 — Allowance Matrix (domestic + overseas)");
  await seedAllowances();

  console.log("\n👥 Step 3/4 — Company Users");
  await seedCompanyUsers();

  console.log("\n💰 Step 4/4 — Advance Cash Sub-categories");
  await seedAdvanceCashSubCategories();

  console.log("\n🩹 Step 5/8 — Flight/visa budget-row participant_user_id backfill");
  const flightVisa = await backfillFlightVisaParticipantId();
  console.log(
    `  ✓ Flight/visa backfill: ${flightVisa.rowsStamped} row(s) stamped, ` +
      `${flightVisa.unmatched.length} unmatched (reported)`,
  );
  if (flightVisa.unmatched.length > 0) {
    console.log(
      "  ⚠ Unmatched flight/visa rows left null (name-fallback read path is the safety net):",
    );
    for (const u of flightVisa.unmatched) {
      console.log(
        `    trip #${u.tripId} row #${u.rowId} [${u.categoryName}] sub_item=${u.subItem ?? "null"}`,
      );
    }
  }

  console.log("\n🩹 Step 6/8 — Per-diem & per-person budget-row participant_user_id backfill");
  const budgetRowIds = await backfillBudgetRowParticipantId();
  console.log(
    `  ✓ Budget-row backfill: ${budgetRowIds.rowsStamped} row(s) stamped, ` +
      `${budgetRowIds.rowsLeftNull} left null (shared/guest/ambiguous)`,
  );

  console.log("\n🩹 Step 7/8 — Per-diem traveller-category backfill");
  const perDiemCategory = await backfillPerDiemTravellerCategory();
  console.log(
    `  ✓ Per-diem category backfill: ${perDiemCategory.rowsUpdated} row(s) re-pointed, ` +
      `${perDiemCategory.rowsAlreadyCorrect} already correct, ` +
      `${perDiemCategory.unmatched.length} unmatched (reported)`,
  );
  if (perDiemCategory.unmatched.length > 0) {
    console.log(
      "  ⚠ Unmatched auto per-diem rows left as-is (read-time attribution is the safety net):",
    );
    for (const u of perDiemCategory.unmatched) {
      console.log(
        `    trip #${u.tripId} expense #${u.expenseId} (participant_user_id=${u.participantUserId ?? "null"}, name=${u.resolvedName ?? "?"}): ${u.reason}`,
      );
    }
  }

  console.log("\n🩹 Step 8/9 — Pre-trip (flight/accommodation/visa) deduction backfill");
  const preTrip = await backfillPreTripExpenses();
  console.log(
    `  ✓ Pre-trip backfill: ${preTrip.rowsInserted} row(s) inserted across ` +
      `${preTrip.tripsBackfilled}/${preTrip.tripsScanned} trip(s)`,
  );

  console.log("\n🩹 Step 9/9 — Orphaned manual expense → reserve category backfill");
  const orphaned = await backfillOrphanedExpenseCategory();
  console.log(
    `  ✓ Orphaned-expense backfill: ${orphaned.rowsRepointed} expense(s) re-pointed across ` +
      `${orphaned.tripsHealed}/${orphaned.tripsScanned} trip(s), ` +
      `${orphaned.skipped.length} trip(s) skipped (reported)`,
  );
  if (orphaned.skipped.length > 0) {
    console.log("  ⚠ Skipped trips (orphans left null, never guessed):");
    for (const s of orphaned.skipped) {
      console.log(`    trip #${s.tripId} (${s.orphanCount} orphan(s)): ${s.reason}`);
    }
  }

  console.log("\n🩹 Step 10/10 — Trip creation status-history backfill");
  const creationHistory = await backfillTripCreationHistory();
  console.log(
    `  ✓ Creation-history backfill: ${creationHistory.inserted} creation row(s) inserted ` +
      `for ${creationHistory.found} history-less trip(s), ${creationHistory.failed} failed`,
  );

  console.log("\n═══════════════════════════════════════════════════════");
  console.log("  ✅  All seeds complete — safe to serve traffic");
  console.log("═══════════════════════════════════════════════════════\n");
  process.exit(0);
}

main().catch((err) => {
  console.error("\n❌ Seed FAILED:", err);
  process.exit(1);
});
