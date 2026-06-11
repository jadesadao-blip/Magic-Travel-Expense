import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  tripsTable,
  usersTable,
  employeeLevelsTable,
  overseasAllowancesTable,
  perDiemRecordsTable,
  type InsertPerDiemRecord,
} from "@workspace/db";

function dateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const cur = new Date(start);
  while (cur <= end) {
    dates.push(cur.toISOString().split("T")[0]);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

type Participant = {
  userId: number | null;
  userName: string;
  role: string;
  accommodationRate: number;
};

export async function generatePerDiemRecords(tripId: number): Promise<number> {
  const [tripRow] = await db
    .select()
    .from(tripsTable)
    .where(eq(tripsTable.id, tripId))
    .limit(1);

  if (!tripRow) throw new Error("Trip not found");

  const participants = (tripRow.participants ?? []) as Participant[];
  if (participants.length === 0) return 0;

  const days = dateRange(tripRow.startDate, tripRow.endDate);
  if (days.length === 0) return 0;

  const userIds = participants
    .map((p) => p.userId)
    .filter((id): id is number => id != null);

  const destination = tripRow.destination?.trim().toLowerCase() ?? null;

  const [userRows, overseasRows] = await Promise.all([
    userIds.length > 0
      ? db
          .select({
            id: usersTable.id,
            fullName: usersTable.fullName,
            employeeLevelId: usersTable.employeeLevelId,
          })
          .from(usersTable)
          .where(inArray(usersTable.id, userIds))
      : Promise.resolve([]),
    destination
      ? db
          .select()
          .from(overseasAllowancesTable)
          .where(eq(overseasAllowancesTable.country, destination))
      : Promise.resolve([]),
  ]);

  const levelIds = userRows
    .map((u) => u.employeeLevelId)
    .filter((id): id is number => id != null);
  const levelRows =
    levelIds.length > 0
      ? await db
          .select()
          .from(employeeLevelsTable)
          .where(inArray(employeeLevelsTable.id, levelIds))
      : [];

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const levelMap = new Map(levelRows.map((l) => [l.id, l]));
  const overseasByLevel = new Map(overseasRows.map((o) => [o.level, o]));
  const hasOverseas = overseasRows.length > 0;

  const existingKeys = new Set<string>();
  const existingRows = await db
    .select({ tripId: perDiemRecordsTable.tripId, userId: perDiemRecordsTable.userId, expenseDate: perDiemRecordsTable.expenseDate })
    .from(perDiemRecordsTable)
    .where(eq(perDiemRecordsTable.tripId, tripId));
  for (const row of existingRows) {
    existingKeys.add(`${row.userId ?? "null"}_${row.expenseDate}`);
  }

  const inserts: InsertPerDiemRecord[] = [];

  for (const participant of participants) {
    const uid = participant.userId;
    const userName = participant.userName;
    const userRow = uid != null ? userMap.get(uid) : null;
    const levelId = userRow?.employeeLevelId ?? null;
    const level = levelId != null ? levelMap.get(levelId) : null;
    const levelNumber = level ? (level as { levelNumber?: number }).levelNumber ?? 0 : 0;

    for (const day of days) {
      const key = `${uid ?? "null"}_${day}`;
      if (existingKeys.has(key)) continue;

      let rateUsed = 0;
      let rateSource: "EMPLOYEE_LEVEL" | "OVERSEAS_ALLOWANCE" = "EMPLOYEE_LEVEL";
      let accommodationRateHint = 0;
      let transportRateHint = 0;

      if (hasOverseas && levelNumber > 0) {
        const overseas = overseasByLevel.get(levelNumber);
        if (overseas) {
          rateSource = "OVERSEAS_ALLOWANCE";
          accommodationRateHint = overseas.accommodationRate;
          transportRateHint = overseas.transportRate;
          rateUsed = overseas.mealRate + overseas.accommodationRate + overseas.transportRate;
        } else if (level) {
          rateUsed = level.perDiemRate;
          accommodationRateHint = level.accommodationRate;
        }
      } else if (level) {
        rateUsed = level.perDiemRate;
        accommodationRateHint = level.accommodationRate;
      }

      inserts.push({
        tripId,
        userId: uid ?? null,
        userName,
        expenseDate: day,
        rateUsed,
        rateSource,
        amountLak: rateUsed,
        isHalfDay: false,
        accommodationRateHint,
        transportRateHint,
      });
    }
  }

  if (inserts.length === 0) return 0;

  await db.insert(perDiemRecordsTable).values(inserts);
  return inserts.length;
}
