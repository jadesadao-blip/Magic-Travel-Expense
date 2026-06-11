import { Router, type IRouter } from "express";
import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  db,
  tripsTable,
  usersTable,
  employeeLevelsTable,
  type Trip,
  type User,
} from "@workspace/db";
import { requireAuth, canSeeAllTrips, isSuperAdmin } from "../lib/auth";

const router: IRouter = Router();

const LOCKED_STATUSES = ["SUBMITTED", "APPROVED", "CLEARED"];

function parseTripId(params: Record<string, string>): number | null {
  const n = Number(params.tripId);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseParticipantParams(
  params: Record<string, string>,
): { tripId: number; userId: number } | null {
  const tripId = Number(params.tripId);
  const userId = Number(params.userId);
  if (!Number.isInteger(tripId) || tripId <= 0) return null;
  if (!Number.isInteger(userId) || userId <= 0) return null;
  return { tripId, userId };
}

function isParticipant(trip: Trip, user: User): boolean {
  if (!trip.participants) return false;
  return trip.participants.some(
    (p) => p.userId !== null && p.userId === user.id,
  );
}

function canAccessTrip(trip: Trip, user: User): boolean {
  return (
    trip.ownerId === user.id || canSeeAllTrips(user) || isParticipant(trip, user)
  );
}

function canManageParticipants(trip: Trip, user: User): boolean {
  return trip.ownerId === user.id || isSuperAdmin(user);
}

async function loadTrip(tripId: number): Promise<Trip | null> {
  const [trip] = await db
    .select()
    .from(tripsTable)
    .where(and(eq(tripsTable.id, tripId), isNull(tripsTable.deletedAt)));
  return trip ?? null;
}

router.get(
  "/trips/:tripId/participants",
  requireAuth,
  async (req, res): Promise<void> => {
    const tripId = parseTripId(req.params as Record<string, string>);
    if (tripId === null) {
      res.status(400).json({ error: "Invalid trip ID" });
      return;
    }

    const trip = await loadTrip(tripId);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (!canAccessTrip(trip, req.appUser!)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const participants = trip.participants ?? [];

    const userIds = participants
      .map((p) => p.userId)
      .filter((id): id is number => id !== null);

    if (userIds.length === 0) {
      res.json({ data: participants.map((p) => ({ ...p, department: null, employeeLevel: null })) });
      return;
    }

    const userRows = await db
      .select({
        id: usersTable.id,
        department: usersTable.department,
        levelName: employeeLevelsTable.levelName,
        levelNumber: employeeLevelsTable.levelNumber,
      })
      .from(usersTable)
      .leftJoin(
        employeeLevelsTable,
        eq(usersTable.employeeLevelId, employeeLevelsTable.id),
      )
      .where(inArray(usersTable.id, userIds));

    const userMap = new Map(userRows.map((u) => [u.id, u]));

    res.json({
      data: participants.map((p) => {
        const info = p.userId != null ? userMap.get(p.userId) : undefined;
        return {
          ...p,
          department: info?.department ?? null,
          employeeLevel:
            info?.levelName != null
              ? { levelName: info.levelName, levelNumber: info.levelNumber }
              : null,
        };
      }),
    });
  },
);

router.post(
  "/trips/:tripId/participants",
  requireAuth,
  async (req, res): Promise<void> => {
    const tripId = parseTripId(req.params as Record<string, string>);
    if (tripId === null) {
      res.status(400).json({ error: "Invalid trip ID" });
      return;
    }

    const { userId, role, accommodationRate } = req.body as {
      userId?: unknown;
      role?: unknown;
      accommodationRate?: unknown;
    };
    if (typeof userId !== "number" || !Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: "userId must be a positive integer" });
      return;
    }
    if (typeof role !== "string" || role.trim().length === 0) {
      res.status(400).json({ error: "role must be a non-empty string" });
      return;
    }
    if (
      accommodationRate !== undefined &&
      typeof accommodationRate !== "number"
    ) {
      res.status(400).json({ error: "accommodationRate must be a number" });
      return;
    }

    const trip = await loadTrip(tripId);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (!canManageParticipants(trip, req.appUser!)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (LOCKED_STATUSES.includes(trip.status)) {
      res.status(400).json({ error: "Cannot modify participants of a locked trip" });
      return;
    }

    const existing = trip.participants ?? [];
    const isDuplicate = existing.some((p) => p.userId === userId);
    if (isDuplicate) {
      res.status(409).json({ error: "Participant already exists on this trip" });
      return;
    }

    const [targetUser] = await db
      .select({
        id: usersTable.id,
        fullName: usersTable.fullName,
        accommodationRate: employeeLevelsTable.accommodationRate,
      })
      .from(usersTable)
      .leftJoin(
        employeeLevelsTable,
        eq(usersTable.employeeLevelId, employeeLevelsTable.id),
      )
      .where(eq(usersTable.id, userId));

    if (!targetUser) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const newParticipant = {
      userId: targetUser.id,
      userName: targetUser.fullName,
      role: role.trim(),
      accommodationRate:
        (accommodationRate as number | undefined) ?? targetUser.accommodationRate ?? 0,
    };

    const updated = [...existing, newParticipant];

    await db
      .update(tripsTable)
      .set({ participants: updated })
      .where(eq(tripsTable.id, trip.id));

    res.status(201).json({ data: newParticipant });
  },
);

router.patch(
  "/trips/:tripId/participants/:userId",
  requireAuth,
  async (req, res): Promise<void> => {
    const parsed = parseParticipantParams(req.params as Record<string, string>);
    if (parsed === null) {
      res.status(400).json({ error: "Invalid parameters" });
      return;
    }

    const { role, accommodationRate } = req.body as {
      role?: unknown;
      accommodationRate?: unknown;
    };
    if (role !== undefined && (typeof role !== "string" || role.trim().length === 0)) {
      res.status(400).json({ error: "role must be a non-empty string" });
      return;
    }
    if (accommodationRate !== undefined && typeof accommodationRate !== "number") {
      res.status(400).json({ error: "accommodationRate must be a number" });
      return;
    }

    const trip = await loadTrip(parsed.tripId);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (!canManageParticipants(trip, req.appUser!)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (LOCKED_STATUSES.includes(trip.status)) {
      res.status(400).json({ error: "Cannot modify participants of a locked trip" });
      return;
    }

    const existing = trip.participants ?? [];
    const idx = existing.findIndex((p) => p.userId === parsed.userId);
    if (idx === -1) {
      res.status(404).json({ error: "Participant not found" });
      return;
    }

    const updated = existing.map((p, i) => {
      if (i !== idx) return p;
      return {
        ...p,
        ...(role !== undefined ? { role: (role as string).trim() } : {}),
        ...(accommodationRate !== undefined ? { accommodationRate: accommodationRate as number } : {}),
      };
    });

    await db
      .update(tripsTable)
      .set({ participants: updated })
      .where(eq(tripsTable.id, trip.id));

    res.json({ data: updated[idx] });
  },
);

router.delete(
  "/trips/:tripId/participants/:userId",
  requireAuth,
  async (req, res): Promise<void> => {
    const parsed = parseParticipantParams(req.params as Record<string, string>);
    if (parsed === null) {
      res.status(400).json({ error: "Invalid parameters" });
      return;
    }

    const trip = await loadTrip(parsed.tripId);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (!canManageParticipants(trip, req.appUser!)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (LOCKED_STATUSES.includes(trip.status)) {
      res.status(400).json({ error: "Cannot modify participants of a locked trip" });
      return;
    }

    if (parsed.userId === trip.ownerId) {
      res.status(400).json({ error: "Cannot remove the trip owner from participants" });
      return;
    }

    const existing = trip.participants ?? [];
    const idx = existing.findIndex((p) => p.userId === parsed.userId);
    if (idx === -1) {
      res.status(404).json({ error: "Participant not found" });
      return;
    }

    const updated = existing.filter((_, i) => i !== idx);

    await db
      .update(tripsTable)
      .set({ participants: updated })
      .where(eq(tripsTable.id, trip.id));

    res.status(204).send();
  },
);

export default router;
