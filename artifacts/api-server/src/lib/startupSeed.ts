/**
 * Startup seed — runs automatically every time the server boots (dev + production).
 * All operations are fully idempotent: SELECT-then-UPDATE-or-INSERT, never blind INSERT.
 * Safe to run on every redeploy; will never throw duplicate-key errors.
 */

import {
  db,
  usersTable,
  employeeLevelsTable,
  advanceCashSubCategoriesTable,
  overseasAllowancesTable,
  dailyExpensesTable,
} from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { logger } from "./logger";

// ── 1. Company Employees ────────────────────────────────────────────────────

interface CompanyUser {
  fullName: string;
  email: string;
  level: number;
  role: string;
}

const COMPANY_USERS: CompanyUser[] = [
  { fullName: "Mr Pheutsapha Phoummasak",    email: "pheutsapha@company.com", level: 8, role: "PRESIDENT" },
  { fullName: "Ms Omo Souliya",              email: "omo@company.com",        level: 4, role: "EMPLOYEE"  },
  { fullName: "Ms Mimee Onluexay",           email: "mimee@company.com",      level: 5, role: "EMPLOYEE"  },
  { fullName: "Ms Latdavanh Manivanh",       email: "latdavanh@company.com",  level: 3, role: "EMPLOYEE"  },
  { fullName: "Ms Monekeo Nuansavanh",       email: "monekeo@company.com",    level: 2, role: "EMPLOYEE"  },
  { fullName: "Ms Fongsavanh Keophomma",     email: "fongsavanh@company.com", level: 3, role: "EMPLOYEE"  },
  { fullName: "Ms Boutthida Saysitthideth",  email: "boutthida@company.com",  level: 4, role: "EMPLOYEE"  },
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/^(mr|ms|mrs|dr)\s+/i, "")
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

async function seedCompanyUsers(): Promise<void> {
  const allLevels = await db.select().from(employeeLevelsTable);
  const levelMap = new Map(allLevels.map((l) => [l.levelNumber, l.id]));

  for (const def of COMPANY_USERS) {
    const slug = slugify(def.fullName);
    const deterministicClerkId = `__provisioned_seed_${slug}`;
    const levelId = levelMap.get(def.level) ?? null;

    // 1. Try match by deterministic clerkUserId
    const [byClerk] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, deterministicClerkId));

    if (byClerk) {
      await db
        .update(usersTable)
        .set({ fullName: def.fullName, email: def.email, role: def.role, employeeLevelId: levelId, status: "ACTIVE" })
        .where(eq(usersTable.id, byClerk.id));
      continue;
    }

    // 2. Try match by email (real Clerk user already linked)
    const [byEmail] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, def.email));

    if (byEmail) {
      await db
        .update(usersTable)
        .set({ role: def.role, employeeLevelId: levelId, status: "ACTIVE" })
        .where(eq(usersTable.id, byEmail.id));
      continue;
    }

    // 3. Insert new provisioned row
    const [inserted] = await db.insert(usersTable).values({
      clerkUserId: deterministicClerkId,
      fullName: def.fullName,
      email: def.email,
      role: def.role,
      status: "ACTIVE",
      employeeLevelId: levelId,
    }).returning();

    const employeeCode = `EMP-${inserted.id.toString().padStart(3, "0")}`;
    await db.update(usersTable).set({ employeeCode }).where(eq(usersTable.id, inserted.id));
  }
}

// ── 1b. Super Admin promotion ──────────────────────────────────────────────
// Production has no SUPER_ADMIN, so the full-edit of employee data (pencil edit
// dialog + PATCH /admin/users/:userId) is unavailable to everyone. Promote the
// single designated account to SUPER_ADMIN. Idempotent: only updates when the
// role differs, leaves all other fields (status, level, name, email) untouched.
const SUPER_ADMIN_EMAIL = "jadesada.o@aidctech.com.la";

async function seedSuperAdmin(): Promise<void> {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(sql`lower(${usersTable.email}) = ${SUPER_ADMIN_EMAIL.toLowerCase()}`);

  if (!user) {
    logger.warn(
      { email: SUPER_ADMIN_EMAIL },
      "Super Admin promotion skipped — user not found (non-fatal)",
    );
    return;
  }

  if (user.role === "SUPER_ADMIN") {
    return;
  }

  await db
    .update(usersTable)
    .set({ role: "SUPER_ADMIN" })
    .where(eq(usersTable.id, user.id));

  logger.info({ email: SUPER_ADMIN_EMAIL }, "Promoted user to SUPER_ADMIN");
}

// ── 2. Employee Levels / Domestic Allowances ────────────────────────────────

const DOMESTIC_LEVELS = [
  { levelNumber: 1, levelName: "ຜູ້ຊ່ວຍ/ຂັບລົດ (Assistant/Driver)",  mealRate: 200_000, hotelRate: 450_000, roomType: "SHARED_BY_GENDER" },
  { levelNumber: 2, levelName: "ຜູ້ຊ່ຽວຊານຈູນຽ (Junior Officer)",    mealRate: 250_000, hotelRate: 450_000, roomType: "SHARED_BY_GENDER" },
  { levelNumber: 3, levelName: "ຜູ້ຊ່ຽວຊານ (Senior Officer)",         mealRate: 300_000, hotelRate: 500_000, roomType: "SHARED_BY_GENDER" },
  { levelNumber: 4, levelName: "ຜູ້ຈັດການ (Manager)",                  mealRate: 350_000, hotelRate: 600_000, roomType: "SHARED_BY_GENDER" },
  { levelNumber: 5, levelName: "ຫົວໜ້າພະແນກ (Head of Dept)",          mealRate: 400_000, hotelRate: 600_000, roomType: "SHARED_BY_GENDER" },
  { levelNumber: 6, levelName: "ຜູ້ອຳນວຍການ (Director)",              mealRate: 450_000, hotelRate: 750_000, roomType: "SHARED_BY_GENDER" },
  { levelNumber: 7, levelName: "ຮອງປະທານ (Vice-President)",            mealRate: 550_000, hotelRate: 850_000, roomType: "PRIVATE"         },
  { levelNumber: 8, levelName: "ທ່ານປະທານ (The President)",            mealRate: 600_000, hotelRate: 1_080_000, roomType: "PRIVATE"       },
] as const;

async function seedDomesticLevels(): Promise<void> {
  for (const d of DOMESTIC_LEVELS) {
    const [existing] = await db
      .select()
      .from(employeeLevelsTable)
      .where(eq(employeeLevelsTable.levelNumber, d.levelNumber));

    if (existing) {
      await db
        .update(employeeLevelsTable)
        .set({ levelName: d.levelName, perDiemRate: d.mealRate, accommodationRate: d.hotelRate, roomType: d.roomType })
        .where(eq(employeeLevelsTable.id, existing.id));
    } else {
      await db.insert(employeeLevelsTable).values({
        levelNumber: d.levelNumber,
        levelName: d.levelName,
        perDiemRate: d.mealRate,
        accommodationRate: d.hotelRate,
        roomType: d.roomType,
      });
    }
  }
}

// ── 3. Advance Cash Sub-Categories ─────────────────────────────────────────

const ADVANCE_CASH_CATEGORIES = [
  "ຄ່າອາຫານ",
  "ຄ່າເດີນທາງ",
  "ຄ່າຮັບຮອງ",
  "ຄ່າລົງທະບຽນ",
  "ຄ່າທິບ",
  "ຄ່າອື່ນໆ",
];

async function seedAdvanceCashCategories(): Promise<void> {
  for (const name of ADVANCE_CASH_CATEGORIES) {
    const [existing] = await db
      .select({ id: advanceCashSubCategoriesTable.id })
      .from(advanceCashSubCategoriesTable)
      .where(eq(advanceCashSubCategoriesTable.name, name));

    if (!existing) {
      await db.insert(advanceCashSubCategoriesTable).values({ name, isActive: true });
    }
  }
}

/**
 * One-time idempotent cleanup of legacy bilingual advance-cash sub-categories
 * (e.g. "ຄ່າອາຫານ (Meals)") that were seeded by an earlier version and now
 * duplicate the canonical Lao-only names. Any expenses referencing a stale row
 * are repointed to its canonical equivalent before the stale row is removed.
 * After the duplicates are gone this is a harmless no-op on every boot.
 *
 * Runs PRE-TRAFFIC (before the server accepts requests) so no concurrent
 * expense insert can race between the repoint and delete steps, which would
 * otherwise be silently nulled by the ON DELETE SET NULL foreign key.
 */
const LEGACY_DUPLICATE_NAMES: Record<string, string> = {
  "ຄ່າອາຫານ (Meals)": "ຄ່າອາຫານ",
  "ຄ່າເດີນທາງ (Transport)": "ຄ່າເດີນທາງ",
  "ຄ່າຮັບຮອງ (VIP)": "ຄ່າຮັບຮອງ",
  "ຄ່າລົງທະບຽນ (Registration)": "ຄ່າລົງທະບຽນ",
  "ຄ່າທິບ (Tips)": "ຄ່າທິບ",
  "ອື່ນໆ (Miscellaneous)": "ຄ່າອື່ນໆ",
};

export async function cleanupLegacyAdvanceCashCategories(): Promise<void> {
  for (const [staleName, canonicalName] of Object.entries(LEGACY_DUPLICATE_NAMES)) {
    const [stale] = await db
      .select({ id: advanceCashSubCategoriesTable.id })
      .from(advanceCashSubCategoriesTable)
      .where(eq(advanceCashSubCategoriesTable.name, staleName));
    if (!stale) continue;

    // Ensure the canonical replacement exists before removing the stale row,
    // so a stale row is never deleted without a destination to repoint to.
    const [existingCanonical] = await db
      .select({ id: advanceCashSubCategoriesTable.id })
      .from(advanceCashSubCategoriesTable)
      .where(eq(advanceCashSubCategoriesTable.name, canonicalName));

    let canonicalId = existingCanonical?.id;
    if (canonicalId == null) {
      const [inserted] = await db
        .insert(advanceCashSubCategoriesTable)
        .values({ name: canonicalName, isActive: true })
        .returning({ id: advanceCashSubCategoriesTable.id });
      canonicalId = inserted.id;
    }

    // Repoint expenses then delete the stale row atomically.
    await db.transaction(async (tx) => {
      await tx
        .update(dailyExpensesTable)
        .set({ advanceCashSubCategoryId: canonicalId })
        .where(eq(dailyExpensesTable.advanceCashSubCategoryId, stale.id));
      await tx
        .delete(advanceCashSubCategoriesTable)
        .where(eq(advanceCashSubCategoriesTable.id, stale.id));
    });
  }
}

// ── 4. Overseas Allowances ──────────────────────────────────────────────────

const OVERSEAS_ALLOWANCES = [
  { country: "ກຳປູເຈຍ (Cambodia)",                  countryCode: "KH", rates: { 1: 50, 2: 60, 3: 60, 4: 70,  5: 70,  6: 80,  7: 90,  8: 100 } },
  { country: "ໄທ (Thailand)",                        countryCode: "TH", rates: { 1: 50, 2: 60, 3: 60, 4: 70,  5: 70,  6: 80,  7: 90,  8: 110 } },
  { country: "ຫວຽດນາມ (Vietnam)",                    countryCode: "VN", rates: { 1: 50, 2: 60, 3: 60, 4: 70,  5: 70,  6: 80,  7: 90,  8: 100 } },
  { country: "ມຽນມາ (Myanmar)",                      countryCode: "MM", rates: { 1: 50, 2: 60, 3: 60, 4: 70,  5: 70,  6: 80,  7: 90,  8: 110 } },
  { country: "ຈີນ/ຮົງກົງ (China/HK)",                countryCode: "CN", rates: { 1: 60, 2: 70, 3: 70, 4: 80,  5: 80,  6: 90,  7: 100, 8: 120 } },
  { country: "ມາເລເຊຍ/ອິນໂດ (Malaysia/Indonesia)",   countryCode: "MY", rates: { 1: 60, 2: 70, 3: 70, 4: 80,  5: 80,  6: 90,  7: 100, 8: 120 } },
  { country: "ສິງກະໂປ (Singapore)",                  countryCode: "SG", rates: { 1: 60, 2: 70, 3: 70, 4: 80,  5: 80,  6: 90,  7: 100, 8: 120 } },
  { country: "ອິນເດຍ (India)",                       countryCode: "IN", rates: { 1: 50, 2: 60, 3: 60, 4: 70,  5: 70,  6: 80,  7: 90,  8: 100 } },
  { country: "ຍີ່ປຸ່ນ (Japan)",                       countryCode: "JP", rates: { 1: 70, 2: 90, 3: 90, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ເກົາຫຼີໃຕ້ (South Korea)",              countryCode: "KR", rates: { 1: 60, 2: 70, 3: 70, 4: 80,  5: 80,  6: 90,  7: 100, 8: 120 } },
  { country: "ອາເມລິກາ (America)",                   countryCode: "US", rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ອົດສະຕຣາລີ/NZ (Australia/NZ)",         countryCode: "AU", rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ຢູໂລບ (Europe)",                       countryCode: "EU", rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ອັງກິດ (United Kingdom)",              countryCode: "GB", rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ລັດເຊຍ (Russia)",                      countryCode: "RU", rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
  { country: "ສະຫະລັດອາລັບເອມິເລດ (UAE)",           countryCode: "AE", rates: { 1: 70, 2: 80, 3: 80, 4: 100, 5: 100, 6: 110, 7: 120, 8: 150 } },
] as const;

async function seedOverseasAllowances(): Promise<void> {
  for (const entry of OVERSEAS_ALLOWANCES) {
    for (const [lvlStr, mealRate] of Object.entries(entry.rates)) {
      const level = Number(lvlStr);
      const [existing] = await db
        .select()
        .from(overseasAllowancesTable)
        .where(and(
          eq(overseasAllowancesTable.countryCode, entry.countryCode),
          eq(overseasAllowancesTable.level, level),
        ));

      if (existing) {
        await db
          .update(overseasAllowancesTable)
          .set({ country: entry.country, mealRate })
          .where(eq(overseasAllowancesTable.id, existing.id));
      } else {
        await db.insert(overseasAllowancesTable).values({
          country: entry.country,
          countryCode: entry.countryCode,
          level,
          mealRate,
        });
      }
    }
  }
}

// ── Main entry ──────────────────────────────────────────────────────────────

export async function runStartupSeed(): Promise<void> {
  try {
    logger.info("Running startup seed…");

    // Levels must come first so company users can reference level IDs
    await seedDomesticLevels();
    await seedCompanyUsers();
    await seedSuperAdmin();
    await seedAdvanceCashCategories();
    await cleanupLegacyAdvanceCashCategories();
    await seedOverseasAllowances();

    logger.info("Startup seed complete ✓");
  } catch (err) {
    // Never crash the server over a seed failure — log and continue
    logger.error({ err }, "Startup seed failed (non-fatal)");
  }
}
