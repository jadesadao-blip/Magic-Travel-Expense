import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import {
  GetCurrentUserResponse,
  UpdateCurrentUserBody,
  UpdateCurrentUserResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

function serializeUser(user: typeof usersTable.$inferSelect) {
  return {
    id: user.id,
    clerkUserId: user.clerkUserId,
    employeeCode: user.employeeCode,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    department: user.department,
    position: user.position,
    defaultExchangeRates: user.defaultExchangeRates ?? null,
  };
}

router.get("/me", requireAuth, async (req, res): Promise<void> => {
  res.json(GetCurrentUserResponse.parse(serializeUser(req.appUser!)));
});

router.patch("/me", requireAuth, async (req, res): Promise<void> => {
  const parsed = UpdateCurrentUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // `role` is privileged: roles are visibility scopes (EMPLOYEE sees own,
  // MANAGER/FINANCE see all), so allowing self-assignment here would let any
  // employee grant themselves all-trip visibility. Only profile fields are
  // updatable through this self-service endpoint.
  const { role: _ignoredRole, ...profileUpdates } = parsed.data;

  const [updated] = await db
    .update(usersTable)
    .set(profileUpdates)
    .where(eq(usersTable.id, req.appUser!.id))
    .returning();

  res.json(UpdateCurrentUserResponse.parse(serializeUser(updated)));
});

export default router;
