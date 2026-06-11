import { and, eq } from "drizzle-orm";
import { db, tripCollaboratorsTable, usersTable } from "@workspace/db";
import type { User } from "@workspace/db";

export type TripRole = "OWNER" | "EDITOR" | "VIEWER" | null;

export async function getTripRole(
  tripId: number,
  userId: number,
): Promise<TripRole> {
  const [row] = await db
    .select({ role: tripCollaboratorsTable.role })
    .from(tripCollaboratorsTable)
    .where(
      and(
        eq(tripCollaboratorsTable.tripId, tripId),
        eq(tripCollaboratorsTable.userId, userId),
      ),
    );
  if (!row) return null;
  return row.role as TripRole;
}

export function canEditExpenses(role: TripRole): boolean {
  return role === "OWNER" || role === "EDITOR";
}

export function canSubmitTrip(role: TripRole): boolean {
  return role === "OWNER";
}

export function canDeleteTrip(role: TripRole): boolean {
  return role === "OWNER";
}

export function canInviteCollaborator(role: TripRole): boolean {
  return role === "OWNER";
}

export function canViewTrip(role: TripRole, user: User): boolean {
  if (role !== null) return true;
  return (
    user.role === "PRESIDENT" ||
    user.role === "FINANCE" ||
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN"
  );
}

export async function getCollaboratorList(tripId: number) {
  return db
    .select({
      userId: tripCollaboratorsTable.userId,
      userName: usersTable.fullName,
      email: usersTable.email,
      avatarUrl: usersTable.avatarUrl,
      role: tripCollaboratorsTable.role,
      invitedBy: tripCollaboratorsTable.invitedBy,
      joinedAt: tripCollaboratorsTable.joinedAt,
    })
    .from(tripCollaboratorsTable)
    .innerJoin(
      usersTable,
      eq(tripCollaboratorsTable.userId, usersTable.id),
    )
    .where(eq(tripCollaboratorsTable.tripId, tripId));
}
