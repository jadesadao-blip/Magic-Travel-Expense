/**
 * Seed permanent company employees into the app DB.
 *
 * Uses deterministic clerkUserId values (`__provisioned_seed_<slug>`) so the
 * script is idempotent — re-running on republish will UPSERT, not duplicate.
 *
 * When an employee later signs in via Clerk, auth.ts links their real Clerk
 * account to this provisioned row by matching on email.
 *
 * Run: pnpm --filter @workspace/scripts run seed-company-users
 */

import { db, usersTable, employeeLevelsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

interface CompanyUser {
  fullName: string;
  email: string;
  level: number;
  role: string;
}

const COMPANY_USERS: CompanyUser[] = [
  { fullName: "Mr Pheutsapha Phoummasak", email: "pheutsapha@company.com",  level: 8, role: "PRESIDENT" },
  { fullName: "Ms Omo Souliya",           email: "omo@company.com",          level: 4, role: "EMPLOYEE"  },
  { fullName: "Ms Mimee Onluexay",        email: "mimee@company.com",        level: 5, role: "EMPLOYEE"  },
  { fullName: "Ms Latdavanh Manivanh",    email: "latdavanh@company.com",    level: 3, role: "EMPLOYEE"  },
  { fullName: "Ms Monekeo Nuansavanh",    email: "monekeo@company.com",      level: 2, role: "EMPLOYEE"  },
  { fullName: "Ms Fongsavanh Keophomma",  email: "fongsavanh@company.com",   level: 3, role: "EMPLOYEE"  },
  { fullName: "Ms Boutthida Saysitthideth", email: "boutthida@company.com", level: 4, role: "EMPLOYEE"  },
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/^(mr|ms|mrs|dr)\s+/i, "")
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

async function main() {
  console.log("🌱 Seeding permanent company employees…\n");

  const allLevels = await db.select().from(employeeLevelsTable);
  const levelMap = new Map(allLevels.map((l) => [l.levelNumber, l.id]));

  if (levelMap.size === 0) {
    console.warn(
      "⚠️  employee_levels table is empty — users will be seeded WITHOUT a level link.\n" +
        "   Run the admin Levels page to add levels, then re-run this script.\n",
    );
  }

  for (const def of COMPANY_USERS) {
    const slug = slugify(def.fullName);
    const deterministicClerkId = `__provisioned_seed_${slug}`;
    const levelId = levelMap.get(def.level) ?? null;

    const values = {
      clerkUserId: deterministicClerkId,
      fullName: def.fullName,
      email: def.email,
      role: def.role,
      status: "ACTIVE" as const,
      employeeLevelId: levelId,
    };

    console.log(`→ ${def.fullName} [Level ${def.level}, ${def.role}]`);

    // 1. Try exact match by deterministic clerkUserId
    const [byClerk] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, deterministicClerkId));

    if (byClerk) {
      await db
        .update(usersTable)
        .set({ fullName: def.fullName, email: def.email, role: def.role, employeeLevelId: levelId, status: "ACTIVE" })
        .where(eq(usersTable.id, byClerk.id));
      console.log(`  ✓ Updated existing row (id=${byClerk.id})`);
      continue;
    }

    // 2. Try match by email — could be a real Clerk user already linked
    const [byEmail] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, def.email));

    if (byEmail) {
      await db
        .update(usersTable)
        .set({ role: def.role, employeeLevelId: levelId, status: "ACTIVE" })
        .where(eq(usersTable.id, byEmail.id));
      console.log(`  ✓ Updated by email match (id=${byEmail.id})`);
      continue;
    }

    // 3. Insert new provisioned row
    const [inserted] = await db.insert(usersTable).values(values).returning();
    const employeeCode = `EMP-${inserted.id.toString().padStart(3, "0")}`;
    await db
      .update(usersTable)
      .set({ employeeCode })
      .where(eq(usersTable.id, inserted.id));
    console.log(`  ✓ Created new provisioned row (id=${inserted.id}, code=${employeeCode})`);
  }

  console.log("\n🎉 Company seed complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
