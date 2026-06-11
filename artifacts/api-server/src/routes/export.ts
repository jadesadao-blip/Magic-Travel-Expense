import { Router } from "express";
import { requireAuth } from "../lib/auth";
import { db, tripsTable, dailyExpensesTable } from "@workspace/db";
import { and, gte, lte, inArray, isNull, eq, count, min, max } from "drizzle-orm";
import type { User } from "@workspace/db";

const router = Router();

function canBatchExport(user: User): boolean {
  return (
    user.role === "FINANCE" ||
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN"
  );
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function buildTripConditions(
  status: string | string[] | undefined,
  from: string | undefined,
  to: string | undefined,
) {
  const conditions = [];
  if (status) {
    const statuses = Array.isArray(status) ? status : [status];
    conditions.push(inArray(tripsTable.status, statuses));
  }
  if (from) conditions.push(gte(tripsTable.startDate, from));
  if (to) conditions.push(lte(tripsTable.endDate, to));
  return conditions;
}

router.get("/export/excel/preview", requireAuth, async (req, res): Promise<void> => {
  if (!canBatchExport(req.appUser!)) {
    res.status(403).json({ error: "Forbidden: FINANCE or ADMIN role required" });
    return;
  }

  const { status, from, to } = req.query as Record<string, string | string[] | undefined>;

  if (from && (typeof from !== "string" || !DATE_RE.test(from))) {
    res.status(400).json({ error: "from must be a date in YYYY-MM-DD format" });
    return;
  }
  if (to && (typeof to !== "string" || !DATE_RE.test(to))) {
    res.status(400).json({ error: "to must be a date in YYYY-MM-DD format" });
    return;
  }

  try {
    const conditions = buildTripConditions(status, from as string | undefined, to as string | undefined);
    const whereClause = conditions.length
      ? and(...(conditions as [ReturnType<typeof eq>, ...ReturnType<typeof eq>[]]))
      : undefined;

    const [tripAgg] = await db
      .select({
        tripCount: count(tripsTable.id),
        minStart: min(tripsTable.startDate),
        maxEnd: max(tripsTable.endDate),
      })
      .from(tripsTable)
      .where(whereClause);

    const tripCount = tripAgg?.tripCount ?? 0;

    if (tripCount === 0) {
      res.json({
        tripCount: 0,
        expenseCount: 0,
        dateRange: { from: null, to: null },
        statuses: [],
      });
      return;
    }

    const tripRows = await db
      .select({ id: tripsTable.id, status: tripsTable.status })
      .from(tripsTable)
      .where(whereClause);

    const tripIds = tripRows.map((t) => t.id);
    const uniqueStatuses = [...new Set(tripRows.map((t) => t.status))].sort();

    const [expAgg] = await db
      .select({ expenseCount: count(dailyExpensesTable.id) })
      .from(dailyExpensesTable)
      .where(
        and(
          inArray(dailyExpensesTable.tripId, tripIds),
          isNull(dailyExpensesTable.deletedAt),
        ),
      );

    res.json({
      tripCount,
      expenseCount: expAgg?.expenseCount ?? 0,
      dateRange: {
        from: tripAgg?.minStart ?? null,
        to: tripAgg?.maxEnd ?? null,
      },
      statuses: uniqueStatuses,
    });
  } catch (err) {
    req.log.error({ err }, "Export preview failed");
    res.status(500).json({ error: "Failed to generate export preview" });
  }
});

router.get("/export/excel", requireAuth, async (req, res): Promise<void> => {
  if (!canBatchExport(req.appUser!)) {
    res.status(403).json({ error: "Forbidden: FINANCE or ADMIN role required" });
    return;
  }

  const { status, from, to } = req.query as Record<string, string | string[] | undefined>;

  if (from && (typeof from !== "string" || !DATE_RE.test(from))) {
    res.status(400).json({ error: "from must be a date in YYYY-MM-DD format" });
    return;
  }
  if (to && (typeof to !== "string" || !DATE_RE.test(to))) {
    res.status(400).json({ error: "to must be a date in YYYY-MM-DD format" });
    return;
  }

  try {
    const { buildBatchExcel } = await import("../lib/reportExcel.js");
    const buffer = await buildBatchExcel({
      status: status as string | string[] | undefined,
      from: from as string | undefined,
      to: to as string | undefined,
    });

    const now = new Date().toISOString().split("T")[0];
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="trips_batch_${now}.xlsx"`,
    );
    res.end(buffer);
  } catch (err) {
    req.log.error({ err }, "Batch Excel export failed");
    res.status(500).json({ error: "Failed to generate batch export" });
  }
});

export default router;
