import { eq, inArray } from "drizzle-orm";
import {
  db,
  tripsTable,
  usersTable,
  employeeLevelsTable,
  overseasAllowancesTable,
  perDiemRecordsTable,
  type InsertPerDiemRecord,
} from "@workspace/db";
import { getCountryCode } from "../constants/destinations";
import { calculatePerDiem, type Gender } from "./perDiem";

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
  levelNumber?: number | null;
  perDiemRate?: number | null;
  isExternalGuest?: boolean | null;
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

  const destination = tripRow.destination?.trim() ?? null;
  const countryCode = destination ? getCountryCode(destination) : null;

  const [userRows, overseasRows] = await Promise.all([
    userIds.length > 0
      ? db
          .select({
            id: usersTable.id,
            fullName: usersTable.fullName,
            employeeLevelId: usersTable.employeeLevelId,
            gender: usersTable.gender,
          })
          .from(usersTable)
          .where(inArray(usersTable.id, userIds))
      : Promise.resolve([]),
    countryCode
      ? db
          .select()
          .from(overseasAllowancesTable)
          .where(eq(overseasAllowancesTable.countryCode, countryCode))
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

  // Determine if any participant is The President (level 8)
  const tripHasPresident = levelRows.some(
    (l) => (l as { levelNumber?: number }).levelNumber === 8,
  );

  const existingKeys = new Set<string>();
  const existingRows = await db
    .select({
      tripId: perDiemRecordsTable.tripId,
      userId: perDiemRecordsTable.userId,
      expenseDate: perDiemRecordsTable.expenseDate,
    })
    .from(perDiemRecordsTable)
    .where(eq(perDiemRecordsTable.tripId, tripId));
  for (const row of existingRows) {
    existingKeys.add(`${row.userId ?? "null"}_${row.expenseDate}`);
  }

  const inserts: InsertPerDiemRecord[] = [];

  for (const participant of participants) {
    const uid = participant.userId;
    const userName = participant.userName;
    const isGuest = uid == null;
    const userRow = uid != null ? userMap.get(uid) : null;
    const levelId = userRow?.employeeLevelId ?? null;
    const level = levelId != null ? levelMap.get(levelId) : null;
    // Employees take their level from the DB; external / consultant guests
    // carry their level-equivalent rate on the participant record itself.
    const levelNumber = level
      ? (level as { levelNumber?: number }).levelNumber ?? 0
      : isGuest
        ? participant.levelNumber ?? 0
        : 0;
    const gender = ((userRow?.gender ?? "UNSPECIFIED") || "UNSPECIFIED") as Gender;
    const guestRate = participant.perDiemRate ?? 0;

    for (const day of days) {
      // Guests share a null userId, so key by name to avoid collisions.
      const key = `${uid ?? `name:${userName}`}_${day}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      let rateUsed = 0;
      let rateSource: "EMPLOYEE_LEVEL" | "OVERSEAS_ALLOWANCE" = "EMPLOYEE_LEVEL";
      let accommodationRateHint = 0;
      let transportRateHint = 0;
      let amountLak = 0;
      let multiplier = 1.0;
      let ruleApplied: string | null = null;

      if (hasOverseas && levelNumber > 0) {
        const overseas = overseasByLevel.get(levelNumber);
        if (overseas) {
          rateSource = "OVERSEAS_ALLOWANCE";
          const totalRate =
            ((overseas.mealRate as number) ?? 0) +
            ((overseas.accommodationRate as number) ?? 0) +
            ((overseas.transportRate as number) ?? 0);
          rateUsed = totalRate;
          amountLak = totalRate;
          accommodationRateHint = (overseas.accommodationRate as number) ?? 0;
          transportRateHint = (overseas.transportRate as number) ?? 0;
        } else if (level) {
          const result = calculatePerDiem({
            tripType: "domestic",
            employeeLevel: levelNumber,
            gender,
            tripHasPresident,
            numberOfDays: 1,
            mealRateLak: (level as { perDiemRate?: number }).perDiemRate ?? 0,
          });
          rateUsed = result.dailyRate;
          multiplier = result.multiplier;
          ruleApplied = result.ruleApplied;
          amountLak = result.dailyRate * result.multiplier;
          accommodationRateHint =
            (level as { accommodationRate?: number }).accommodationRate ?? 0;
        }
      } else if (level) {
        const result = calculatePerDiem({
          tripType: "domestic",
          employeeLevel: levelNumber,
          gender,
          tripHasPresident,
          numberOfDays: 1,
          mealRateLak: (level as { perDiemRate?: number }).perDiemRate ?? 0,
        });
        rateUsed = result.dailyRate;
        multiplier = result.multiplier;
        ruleApplied = result.ruleApplied;
        amountLak = result.dailyRate * result.multiplier;
        accommodationRateHint =
          (level as { accommodationRate?: number }).accommodationRate ?? 0;
      } else if (isGuest && guestRate > 0) {
        // External / consultant guest: use the carried level-equivalent LAK
        // rate (no employee record, no 70% president rule).
        rateSource = "EMPLOYEE_LEVEL";
        rateUsed = guestRate;
        amountLak = guestRate;
        accommodationRateHint = participant.accommodationRate ?? 0;
      }

      inserts.push({
        tripId,
        userId: uid ?? null,
        userName,
        expenseDate: day,
        rateUsed,
        rateSource,
        amountLak,
        isHalfDay: false,
        accommodationRateHint,
        transportRateHint,
        multiplier: multiplier.toFixed(2),
        ruleApplied,
      });
    }
  }

  if (inserts.length === 0) return 0;

  await db.insert(perDiemRecordsTable).values(inserts);
  return inserts.length;
}
