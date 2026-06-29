import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { eq, asc, and, inArray } from "drizzle-orm";
import { db, overseasAllowancesTable, employeeLevelsTable, tripsTable, usersTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { getCountryCode } from "../constants/destinations";
import { calculatePerDiem, formatPerDiemBreakdown } from "../lib/perDiem";
import {
  MSG_RECORD_NOT_FOUND,
  MSG_TRIP_NOT_FOUND,
  MSG_USER_NOT_FOUND,
  MSG_INVALID_DATA,
  MSG_ADMIN_ONLY,
} from "../lib/messages";
import { msg } from "../lib/locale";

const router: IRouter = Router();

function requireAdminOrSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.appUser?.role;
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    res.status(403).json({ error: msg(req, MSG_ADMIN_ONLY) });
    return;
  }
  next();
}

// ── Handlers for overseas allowances ─────────────────────────────────────────

async function listOverseasAllowances(req: Request, res: Response): Promise<void> {
  const { country, level } = req.query as { country?: string; level?: string };

  const conditions = [];
  if (country && country.trim().length > 0) {
    conditions.push(eq(overseasAllowancesTable.country, country.trim()));
  }
  if (level !== undefined) {
    const lvl = Number(level);
    if (!Number.isInteger(lvl) || lvl <= 0) {
      res.status(400).json({ error: "level must be a positive integer" });
      return;
    }
    conditions.push(eq(overseasAllowancesTable.level, lvl));
  }

  const rows = await db
    .select()
    .from(overseasAllowancesTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(overseasAllowancesTable.country), asc(overseasAllowancesTable.level));
  res.json(rows);
}

async function createOverseasAllowance(req: Request, res: Response): Promise<void> {
  const { country, level, mealRate, accommodationRate, transportRate, notes } = req.body as {
    country?: unknown;
    level?: unknown;
    mealRate?: unknown;
    accommodationRate?: unknown;
    transportRate?: unknown;
    notes?: unknown;
  };
  if (
    typeof country !== "string" ||
    country.trim().length === 0 ||
    typeof level !== "number" ||
    !Number.isInteger(level) ||
    level <= 0 ||
    typeof mealRate !== "number" ||
    mealRate < 0
  ) {
    res.status(400).json({ error: "country (string), level (positive integer) and mealRate (non-negative number) are required" });
    return;
  }
  const [created] = await db
    .insert(overseasAllowancesTable)
    .values({
      country: country.trim(),
      level,
      mealRate,
      accommodationRate: typeof accommodationRate === "number" && accommodationRate >= 0 ? accommodationRate : 0,
      transportRate: typeof transportRate === "number" && transportRate >= 0 ? transportRate : 0,
      notes: typeof notes === "string" && notes.trim().length > 0 ? notes.trim() : null,
    })
    .returning();
  res.status(201).json(created);
}

async function patchOverseasAllowance(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { mealRate, accommodationRate, transportRate, notes } = req.body as {
    mealRate?: unknown;
    accommodationRate?: unknown;
    transportRate?: unknown;
    notes?: unknown;
  };
  const patch: Partial<typeof overseasAllowancesTable.$inferInsert> = {};
  if (typeof mealRate === "number" && mealRate >= 0) patch.mealRate = mealRate;
  if (typeof accommodationRate === "number" && accommodationRate >= 0) patch.accommodationRate = accommodationRate;
  if (typeof transportRate === "number" && transportRate >= 0) patch.transportRate = transportRate;
  if (typeof notes === "string") patch.notes = notes.trim() || null;
  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: "At least one field (mealRate, accommodationRate, transportRate, notes) is required" });
    return;
  }
  const [updated] = await db
    .update(overseasAllowancesTable)
    .set(patch)
    .where(eq(overseasAllowancesTable.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: msg(req, MSG_RECORD_NOT_FOUND) });
    return;
  }
  res.json(updated);
}

async function lookupOverseasAllowance(req: Request, res: Response): Promise<void> {
  const { country, level } = req.query as { country?: string; level?: string };
  if (!country || country.trim().length === 0) {
    res.status(400).json({ error: "country query param is required" });
    return;
  }
  const lvl = Number(level);
  if (!level || !Number.isInteger(lvl) || lvl <= 0) {
    res.status(400).json({ error: "level query param must be a positive integer" });
    return;
  }
  const [row] = await db
    .select()
    .from(overseasAllowancesTable)
    .where(and(eq(overseasAllowancesTable.country, country.trim()), eq(overseasAllowancesTable.level, lvl)))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: msg(req, MSG_RECORD_NOT_FOUND) });
    return;
  }
  res.json(row);
}

async function deleteOverseasAllowance(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(overseasAllowancesTable)
    .where(eq(overseasAllowancesTable.id, id))
    .returning({ id: overseasAllowancesTable.id });
  if (!deleted) {
    res.status(404).json({ error: msg(req, MSG_RECORD_NOT_FOUND) });
    return;
  }
  res.sendStatus(204);
}

// ── Legacy overseas allowance paths (/overseas-allowances) ───────────────────

router.get("/overseas-allowances/lookup", requireAuth, lookupOverseasAllowance);
router.get("/overseas-allowances", requireAuth, listOverseasAllowances);
router.post("/overseas-allowances", requireAuth, requireAdminOrSuperAdmin, createOverseasAllowance);
router.patch("/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, patchOverseasAllowance);
router.delete("/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, deleteOverseasAllowance);

// Keep legacy PUT for backward compatibility (ADMIN + SUPER_ADMIN)
router.put(
  "/overseas-allowances/:id",
  requireAuth,
  requireAdminOrSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    const { mealRate } = req.body as { mealRate?: unknown };
    if (isNaN(id) || typeof mealRate !== "number" || mealRate < 0) {
      res.status(400).json({ error: msg(req, MSG_INVALID_DATA) });
      return;
    }
    const [updated] = await db
      .update(overseasAllowancesTable)
      .set({ mealRate })
      .where(eq(overseasAllowancesTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: msg(req, MSG_RECORD_NOT_FOUND) });
      return;
    }
    res.json(updated);
  },
);

// ── Admin master-data paths (/admin/master-data/overseas-allowances) ──────────

router.get("/admin/master-data/overseas-allowances", requireAuth, requireAdminOrSuperAdmin, listOverseasAllowances);
router.post("/admin/master-data/overseas-allowances", requireAuth, requireAdminOrSuperAdmin, createOverseasAllowance);
router.patch("/admin/master-data/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, patchOverseasAllowance);
router.delete("/admin/master-data/overseas-allowances/:id", requireAuth, requireAdminOrSuperAdmin, deleteOverseasAllowance);

// ── Domestic allowances (via employee_levels) ─────────────────────────────────
// Super-admin alias so the allowances page can read/write domestic rates
// without being blocked by the ADMIN-only guard on /api/employee-levels.

router.get("/domestic-allowances", requireAuth, requireAdminOrSuperAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(employeeLevelsTable)
    .orderBy(asc(employeeLevelsTable.levelNumber));
  res.json(rows);
});

router.put(
  "/domestic-allowances/:id",
  requireAuth,
  requireAdminOrSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    const { perDiemRate, accommodationRate } = req.body as {
      perDiemRate?: unknown;
      accommodationRate?: unknown;
    };
    if (
      isNaN(id) ||
      typeof perDiemRate !== "number" ||
      typeof accommodationRate !== "number" ||
      perDiemRate < 0 ||
      accommodationRate < 0
    ) {
      res.status(400).json({ error: msg(req, MSG_INVALID_DATA) });
      return;
    }
    const [updated] = await db
      .update(employeeLevelsTable)
      .set({ perDiemRate, accommodationRate })
      .where(eq(employeeLevelsTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: msg(req, MSG_RECORD_NOT_FOUND) });
      return;
    }
    res.json(updated);
  },
);

// ── Per-Diem Rates read-only endpoints ────────────────────────────────────────

router.get(
  "/admin/per-diem-rates",
  requireAuth,
  requireAdminOrSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { type } = req.query as { type?: string };

    if (type !== "overseas" && type !== "domestic" && type !== undefined) {
      res.status(400).json({ error: "type must be 'overseas' or 'domestic'" });
      return;
    }

    const [domesticRows, overseasRows] = await Promise.all([
      type !== "overseas"
        ? db.select().from(employeeLevelsTable).orderBy(asc(employeeLevelsTable.levelNumber))
        : Promise.resolve([]),
      type !== "domestic"
        ? db.select().from(overseasAllowancesTable).orderBy(asc(overseasAllowancesTable.country), asc(overseasAllowancesTable.level))
        : Promise.resolve([]),
    ]);

    const domestic = domesticRows.map((r) => ({
      id: r.id,
      levelNumber: r.levelNumber,
      levelName: r.levelName,
      mealRateLak: r.perDiemRate,
      accommodationRateLak: r.accommodationRate,
      roomType: r.roomType,
    }));

    const countryMap = new Map<string, { country: string; countryCode: string; rates: { level: number; mealRateUsd: number }[] }>();
    for (const row of overseasRows) {
      const key = row.countryCode;
      if (!countryMap.has(key)) {
        countryMap.set(key, { country: row.country, countryCode: row.countryCode, rates: [] });
      }
      countryMap.get(key)!.rates.push({ level: row.level, mealRateUsd: row.mealRate });
    }
    const overseas = Array.from(countryMap.values());

    if (type === "domestic") { res.json(domestic); return; }
    if (type === "overseas") { res.json(overseas); return; }
    res.json({ domestic, overseas });
  },
);

router.get(
  "/admin/per-diem-rates/preview",
  requireAuth,
  requireAdminOrSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { userId, tripId } = req.query as { userId?: string; tripId?: string };
    const uid = Number(userId);
    const tid = Number(tripId);
    if (!Number.isInteger(uid) || !Number.isInteger(tid) || uid <= 0 || tid <= 0) {
      res.status(400).json({ error: "userId and tripId must be positive integers" });
      return;
    }

    const [[tripRow], [userRow]] = await Promise.all([
      db.select().from(tripsTable).where(eq(tripsTable.id, tid)).limit(1),
      db.select({
        id: usersTable.id,
        fullName: usersTable.fullName,
        employeeLevelId: usersTable.employeeLevelId,
        gender: usersTable.gender,
      }).from(usersTable).where(eq(usersTable.id, uid)).limit(1),
    ]);

    if (!tripRow) { res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) }); return; }
    if (!userRow) { res.status(404).json({ error: msg(req, MSG_USER_NOT_FOUND) }); return; }

    const [levelRow] = userRow.employeeLevelId
      ? await db.select().from(employeeLevelsTable).where(eq(employeeLevelsTable.id, userRow.employeeLevelId)).limit(1)
      : [undefined];

    const levelNumber = levelRow?.levelNumber ?? 0;
    const gender = ((userRow.gender ?? "UNSPECIFIED") || "UNSPECIFIED") as "MALE" | "FEMALE" | "UNSPECIFIED";
    const destination = tripRow.destination?.trim() ?? null;
    const countryCode = destination ? getCountryCode(destination) : null;
    const exchangeRates = (tripRow.exchangeRates ?? []) as { currency: string; rate: number }[];
    const usdToLakRate = exchangeRates.find((r) => r.currency === "USD")?.rate ?? 10_000;

    const start = new Date(`${tripRow.startDate}T00:00:00Z`);
    const end = new Date(`${tripRow.endDate}T00:00:00Z`);
    const numberOfDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1);

    // Determine if trip has president (level 8)
    const participants = (tripRow.participants ?? []) as { userId: number | null }[];
    const participantIds = participants.map((p) => p.userId).filter((id): id is number => id != null);
    let tripHasPresident = false;
    if (participantIds.length > 0) {
      const pUsers = await db.select({ employeeLevelId: usersTable.employeeLevelId }).from(usersTable).where(inArray(usersTable.id, participantIds));
      const pLevelIds = pUsers.map((u) => u.employeeLevelId).filter((id): id is number => id != null);
      if (pLevelIds.length > 0) {
        const pLevels = await db.select({ levelNumber: employeeLevelsTable.levelNumber }).from(employeeLevelsTable).where(inArray(employeeLevelsTable.id, pLevelIds));
        tripHasPresident = pLevels.some((l) => l.levelNumber === 8);
      }
    }

    let mealRateUsd: number | undefined;
    let isOverseas = false;
    if (countryCode && levelNumber > 0) {
      const [overseasRow] = await db.select().from(overseasAllowancesTable)
        .where(and(eq(overseasAllowancesTable.countryCode, countryCode), eq(overseasAllowancesTable.level, levelNumber)))
        .limit(1);
      if (overseasRow) { mealRateUsd = overseasRow.mealRate; isOverseas = true; }
    }

    const params = {
      tripType: isOverseas ? "overseas" as const : "domestic" as const,
      employeeLevel: levelNumber,
      gender,
      tripHasPresident,
      numberOfDays,
      mealRateUsd,
      mealRateLak: levelRow?.perDiemRate,
      usdToLakRate,
    };
    const result = calculatePerDiem(params);
    const breakdown = formatPerDiemBreakdown(params, result);

    res.json({
      userId: uid,
      userName: userRow.fullName,
      employeeLevel: levelNumber,
      gender,
      dailyRate: result.dailyRate,
      multiplier: result.multiplier,
      totalDays: numberOfDays,
      totalAmount: result.totalAmount,
      currency: result.currency,
      ruleApplied: result.ruleApplied,
      breakdown,
      ...(result.currency === "USD" ? { totalAmountLak: result.totalAmount * usdToLakRate } : {}),
    });
  },
);

export default router;
