/**
 * Seed test users for each role into Clerk + app DB.
 * Run once: pnpm --filter @workspace/scripts run seed-test-users
 *
 * Creates:
 *   magic.employee@example.com    — EMPLOYEE
 *   magic.manager@example.com     — MANAGER (PRESIDENT)
 *   magic.finance@example.com     — FINANCE
 *   magic.admin@example.com       — ADMIN
 *   magic.superadmin@example.com  — SUPER_ADMIN
 *   magic.pending@example.com     — EMPLOYEE (dedicated pending-gate e2e user)
 * Password (all): Test@Magic123!
 *
 * Pass --reset to also reset the Clerk password on already-existing accounts,
 * guaranteeing the known-good password regardless of prior manual changes.
 * Alias: pnpm dev:seed:reset
 */

import { createClerkClient } from "@clerk/backend";
import { db, usersTable } from "@workspace/db";
import { EXTERNAL_DEPT } from "@workspace/external";
import { eq } from "drizzle-orm";

const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY! });

const TEST_PASSWORD = "Test@Magic123!";

const RESET = process.argv.includes("--reset");

const TEST_USERS = [
  {
    email: "magic.employee@example.com",
    firstName: "ທົດສອບ",
    lastName: "ພະນັກງານ",
    role: "EMPLOYEE" as const,
  },
  {
    email: "magic.manager@example.com",
    firstName: "ທົດສອບ",
    lastName: "ປະທານ",
    role: "PRESIDENT" as const,
  },
  {
    email: "magic.finance@example.com",
    firstName: "ທົດສອບ",
    lastName: "ການເງິນ",
    role: "FINANCE" as const,
  },
  {
    email: "magic.admin@example.com",
    firstName: "ທົດສອບ",
    lastName: "ຜູ້ດູແລ",
    role: "ADMIN" as const,
  },
  {
    email: "magic.superadmin@example.com",
    firstName: "ທົດສອບ",
    lastName: "ຊູເປີແອດມິນ",
    role: "SUPER_ADMIN" as const,
  },
  {
    email: "magic.external@example.com",
    firstName: "ທົດສອບ",
    lastName: "ພາຍນອກ",
    role: "EMPLOYEE" as const,
    department: EXTERNAL_DEPT,
  },
  {
    // Dedicated user for the mobile pending-approval-gate e2e spec. Seeded with
    // a COMPLETE profile (fullName + department) so it never trips the
    // onboarding gate — the spec flips its status to PENDING/ACTIVE via the
    // admin API at runtime to exercise the PendingApprovalGate. Kept separate
    // from magic.employee so status toggling never corrupts other suites.
    email: "magic.pending@example.com",
    firstName: "ທົດສອບ",
    lastName: "ລໍຖ້າອະນຸມັດ",
    role: "EMPLOYEE" as const,
    department: "HR and Administration",
  },
  {
    // Dedicated user for the mobile onboarding-gate e2e spec. Seeded with a
    // COMPLETE profile so it is clean by default and never trips other suites;
    // the spec resets it at runtime to an INCOMPLETE profile (placeholder name
    // + empty department) and flips its status to PENDING via the admin API to
    // exercise the OnboardingGate, then submits a real name + department and
    // verifies the account STAYS PENDING on the approval gate (PATCH /me no
    // longer auto-activates) until an admin flips it ACTIVE, at which point
    // the user reaches the tabs. Kept separate from magic.employee/
    // magic.pending so the profile + status toggling never corrupts other
    // suites.
    email: "magic.onboarding@example.com",
    firstName: "ທົດສອບ",
    lastName: "ລົງທະບຽນ",
    role: "EMPLOYEE" as const,
    department: "HR and Administration",
  },
  {
    // Dedicated user for the mobile personal-signup e2e spec
    // (artifacts/expense-tracker-mobile/e2e/onboarding-personal-signup.spec.ts).
    // Seeded with a COMPLETE EMPLOYEE profile so it is clean by default; the
    // spec resets it at runtime to an INCOMPLETE profile, chooses the
    // "Personal" account type in the onboarding gate (which flips the account
    // external via department = EXTERNAL_DEPT), and verifies the app lands in
    // the external (activities) home instead of the employee tabs. The spec
    // restores the employee department + ACTIVE status in afterAll. Kept
    // separate from magic.onboarding (owned by the employee-path mobile
    // onboarding spec) because this spec flips the account external, which
    // would corrupt the employee-path suite if they shared a user.
    email: "magic.personalsignup@example.com",
    firstName: "ທົດສອບ",
    lastName: "ບຸກຄົນສ່ວນຕົວ",
    role: "EMPLOYEE" as const,
    department: "HR and Administration",
  },
  {
    // Dedicated user for the WEB signup→onboarding→pending-approval e2e spec
    // (artifacts/expense-tracker/e2e/signup-onboarding-pending.spec.ts). Seeded
    // with a COMPLETE profile so it is clean by default; the spec resets it at
    // runtime to an INCOMPLETE profile (placeholder name + empty department)
    // and flips its status to PENDING via the admin API to replay a fresh
    // self-signup, then completes the two-step onboarding (Employee AND
    // External paths) and verifies the account STAYS PENDING on the approval
    // screen until an admin activates it. Kept separate from
    // magic.onboarding (owned by the mobile onboarding-gate spec) so the two
    // suites can never corrupt each other's profile/status state when run
    // concurrently.
    email: "magic.webonboarding@example.com",
    firstName: "ທົດສອບ",
    lastName: "ລົງທະບຽນເວັບ",
    role: "EMPLOYEE" as const,
    department: "HR and Administration",
  },
  {
    // Dedicated user for the WEB personal-signup e2e spec
    // (artifacts/expense-tracker/e2e/personal-signup-external-home.spec.ts).
    // Seeded with a COMPLETE EMPLOYEE profile so it is clean by default; the
    // spec resets it at runtime to an INCOMPLETE profile, chooses the
    // "Personal" account type in the web onboarding (which flips the account
    // external via department = EXTERNAL_DEPT), and — after an admin
    // activates the account — verifies the web app lands in the external
    // activities area instead of the employee navigation. The spec restores
    // the employee department + ACTIVE status in afterAll. Kept separate from
    // magic.personalsignup (owned by the MOBILE personal-signup spec, which
    // can run concurrently) and magic.webonboarding (owned by the web
    // pending-approval spec) so concurrent suites never corrupt each other's
    // profile/status state.
    email: "magic.webpersonalsignup@example.com",
    firstName: "ທົດສອບ",
    lastName: "ບຸກຄົນເວັບ",
    role: "EMPLOYEE" as const,
    department: "HR and Administration",
  },
];

async function seedUser(def: (typeof TEST_USERS)[number]) {
  let clerkUserId: string;

  const list = await clerk.users.getUserList({
    emailAddress: [def.email],
  });

  if (list.data.length > 0) {
    clerkUserId = list.data[0].id;
    console.log(`  ✓ Clerk user exists: ${def.email} (${clerkUserId})`);

    if (RESET) {
      await clerk.users.updateUser(clerkUserId, { password: TEST_PASSWORD });
      console.log(`  ✓ Clerk password reset to known test password`);
    }
  } else {
    const created = await clerk.users.createUser({
      emailAddress: [def.email],
      password: TEST_PASSWORD,
      firstName: def.firstName,
      lastName: def.lastName,
      skipPasswordChecks: false,
    });
    clerkUserId = created.id;
    console.log(`  ✓ Created Clerk user: ${def.email} (${clerkUserId})`);
  }

  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.clerkUserId, clerkUserId));

  const dept = "department" in def ? def.department : undefined;

  if (existing) {
    await db
      .update(usersTable)
      .set({
        role: def.role,
        fullName: `${def.firstName} ${def.lastName}`,
        email: def.email,
        ...(dept !== undefined ? { department: dept } : {}),
      })
      .where(eq(usersTable.clerkUserId, clerkUserId));
    console.log(`  ✓ Updated DB role → ${def.role}${dept ? ` / dept: ${dept}` : ""}`);
  } else {
    await db.insert(usersTable).values({
      clerkUserId,
      fullName: `${def.firstName} ${def.lastName}`,
      email: def.email,
      role: def.role,
      ...(dept !== undefined ? { department: dept } : {}),
    });
    console.log(`  ✓ Provisioned in DB with role ${def.role}${dept ? ` / dept: ${dept}` : ""}`);
  }
}

async function main() {
  if (RESET) {
    console.log("🔄 Seeding test users (reset mode — passwords will be overwritten)…\n");
  } else {
    console.log("🌱 Seeding test users…\n");
  }

  for (const u of TEST_USERS) {
    console.log(`→ ${u.email} [${u.role}]`);
    await seedUser(u);
  }

  console.log(`\n🎉 Done! Password for all accounts: ${TEST_PASSWORD}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
