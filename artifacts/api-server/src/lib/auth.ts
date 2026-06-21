import type { Request, Response, NextFunction } from "express";
import { getAuth, clerkClient } from "@clerk/express";
import { eq, sql } from "drizzle-orm";
import { db, usersTable, type User } from "@workspace/db";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      appUser?: User;
    }
  }
}

// Email addresses that are automatically granted ADMIN role on first sign-up.
const BOOTSTRAP_ADMIN_EMAILS = new Set<string>([
  "jadesada.o@aidctech.com.la",
]);

const PRESIDENT_PHONES = new Set([
  "8562088888898",
  "+8562088888898",
  "02088888898",
  "8562055509800",
  "+8562055509800",
  "02055509800",
]);

// Lowercase email addresses that belong to the President.
// Populated at deploy time; compared case-insensitively.
const PRESIDENT_EMAILS = new Set<string>([
  // e.g. "president@example.com"
]);

function isPresidentCredential(email: string | null, phone: string | null): boolean {
  if (phone && PRESIDENT_PHONES.has(phone.trim())) return true;
  if (email && PRESIDENT_EMAILS.has(email.trim().toLowerCase())) return true;
  return false;
}

async function getOrCreateAppUser(clerkUserId: string): Promise<User> {
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.clerkUserId, clerkUserId));
  if (existing) return existing;

  // Fetch Clerk profile early so we can attempt email-based provisioning link
  let fullName = "ຜູ້ໃຊ້ໃໝ່";
  let email: string | null = null;
  let phone: string | null = null;
  let isPresident = false;
  try {
    const clerkUser = await clerkClient.users.getUser(clerkUserId);
    const name = [clerkUser.firstName, clerkUser.lastName]
      .filter(Boolean)
      .join(" ")
      .trim();
    fullName =
      name ||
      clerkUser.username ||
      clerkUser.emailAddresses?.[0]?.emailAddress ||
      fullName;
    // Normalise to lowercase so DB comparisons are stable regardless of how
    // different OAuth providers capitalise the address.
    email = (clerkUser.emailAddresses?.[0]?.emailAddress ?? null)
      ?.trim()
      .toLowerCase() ?? null;
    const primaryPhone = clerkUser.phoneNumbers?.find(
      (p) => p.id === clerkUser.primaryPhoneNumberId,
    )?.phoneNumber ?? clerkUser.phoneNumbers?.[0]?.phoneNumber ?? null;
    phone = primaryPhone;
    if (isPresidentCredential(email, primaryPhone)) {
      isPresident = true;
    }
  } catch {
    // If Clerk lookup fails, fall back to defaults; provisioning still succeeds.
  }

  // Link an existing user by email.
  // This covers two cases:
  //   1. Admin pre-provisioned the account (clerkUserId starts with __provisioned_)
  //   2. The user's Clerk account was recreated and their clerkUserId changed
  // In both cases we update only the session fields (clerkUserId, fullName, phone)
  // and NEVER touch status/role — an approved user stays approved forever.
  // The comparison is case-insensitive to handle OAuth providers that vary
  // capitalisation between sign-ins.
  if (email) {
    const [byEmail] = await db
      .select()
      .from(usersTable)
      .where(sql`LOWER(${usersTable.email}) = ${email}`);
    if (byEmail) {
      const [linked] = await db
        .update(usersTable)
        .set({ clerkUserId, fullName, phone })
        .where(eq(usersTable.id, byEmail.id))
        .returning();
      return linked;
    }
  }

  const isBootstrapAdmin =
    email !== null && BOOTSTRAP_ADMIN_EMAILS.has(email);
  const assignedRole = isBootstrapAdmin ? "ADMIN" : isPresident ? "PRESIDENT" : "EMPLOYEE";
  const assignedStatus = isBootstrapAdmin ? "ACTIVE" : "PENDING";

  // If the only name we could derive was the email address (no real first/last
  // name from Clerk), store a neutral placeholder and flag the account so the
  // frontend prompts the user to enter their real name on first login.
  const fellBackToEmail = fullName.includes("@");
  const createdFullName = fellBackToEmail ? "ຜູ້ໃຊ້ໃໝ່" : fullName;
  const needsProfileUpdate = fellBackToEmail;

  const [created] = await db
    .insert(usersTable)
    .values({
      clerkUserId,
      fullName: createdFullName,
      email,
      phone,
      role: assignedRole,
      status: assignedStatus,
      needsProfileUpdate,
    })
    .onConflictDoNothing()
    .returning();

  if (!created) {
    // Concurrent request already inserted this user — fetch the existing row.
    const [refetched] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, clerkUserId));
    return refetched;
  }

  const employeeCode = `EMP-${created.id.toString().padStart(3, "0")}`;
  const [withCode] = await db
    .update(usersTable)
    .set({ employeeCode })
    .where(eq(usersTable.id, created.id))
    .returning();
  return withCode;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const auth = getAuth(req);
  const clerkUserId = auth?.userId;
  if (!clerkUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    req.appUser = await getOrCreateAppUser(clerkUserId);
    next();
  } catch (error) {
    req.log.error({ err: error }, "Failed to provision user");
    res.status(500).json({ error: "Failed to load user" });
  }
}

export function isSuperAdmin(user: User): boolean {
  return user.role === "SUPER_ADMIN";
}

// ADMIN and SUPER_ADMIN can manage (add/edit/delete) any trip's content
// (expenses, exchange logs, budget plan/categories) regardless of ownership.
export function canManageAllTrips(user: User): boolean {
  return user.role === "ADMIN" || user.role === "SUPER_ADMIN";
}

export function canSeeAllTrips(user: User): boolean {
  return user.role === "PRESIDENT" || user.role === "FINANCE" || user.role === "ADMIN" || user.role === "SUPER_ADMIN";
}
