import type { Request, Response, NextFunction } from "express";
import { getAuth, clerkClient } from "@clerk/express";
import { eq } from "drizzle-orm";
import { db, usersTable, type User } from "@workspace/db";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      appUser?: User;
    }
  }
}

async function getOrCreateAppUser(clerkUserId: string): Promise<User> {
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.clerkUserId, clerkUserId));
  if (existing) return existing;

  let fullName = "ຜູ້ໃຊ້ໃໝ່";
  let email: string | null = null;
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
    email = clerkUser.emailAddresses?.[0]?.emailAddress ?? null;
  } catch {
    // If Clerk lookup fails, fall back to defaults; provisioning still succeeds.
  }

  const [created] = await db
    .insert(usersTable)
    .values({ clerkUserId, fullName, email, role: "EMPLOYEE" })
    .returning();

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

export function canSeeAllTrips(user: User): boolean {
  return user.role === "MANAGER" || user.role === "FINANCE" || user.role === "ADMIN";
}
