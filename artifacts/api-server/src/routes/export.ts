import { Router } from "express";
import { requireAuth } from "../lib/auth";
import { db, tripsTable, dailyExpensesTable, exportLogsTable, usersTable } from "@workspace/db";
import { and, gte, lte, lt, inArray, isNull, eq, count, min, max, desc } from "drizzle-orm";
import type { User, ExportLog } from "@workspace/db";
import { logger } from "../lib/logger";

const router = Router();

const RETENTION_DEFAULT = 90;
const RETENTION_MAX = 3650;

/**
 * Parse and validate the EXPORT_LOG_RETENTION_DAYS environment variable.
 * Falls back to RETENTION_DEFAULT (90) and logs a warning if the value is
 * absent, non-numeric, non-positive, or exceeds RETENTION_MAX (3650).
 */
export function parseRetentionDays(raw: string | undefined): number {
  if (raw === undefined || raw === "") return RETENTION_DEFAULT;
  const parsed = parseInt(raw, 10);
  if (isNaN(parsed) || parsed <= 0 || parsed > RETENTION_MAX) {
    logger.warn(
      { EXPORT_LOG_RETENTION_DAYS: raw },
      `EXPORT_LOG_RETENTION_DAYS="${raw}" is invalid (must be a positive integer ≤ ${RETENTION_MAX}); falling back to ${RETENTION_DEFAULT} days`,
    );
    return RETENTION_DEFAULT;
  }
  return parsed;
}

// Configurable via EXPORT_LOG_RETENTION_DAYS env var (positive integer, ≤ 3650 days). Defaults to 90.
const EXPORT_LOG_RETENTION_DAYS = parseRetentionDays(process.env.EXPORT_LOG_RETENTION_DAYS);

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
    const statuses = status
      ? Array.isArray(status)
        ? status
        : [status]
      : [];

    const conditions = buildTripConditions(status, from as string | undefined, to as string | undefined);
    const whereClause = conditions.length
      ? and(...(conditions as [ReturnType<typeof eq>, ...ReturnType<typeof eq>[]]))
      : undefined;

    const tripRows = await db
      .select({ id: tripsTable.id })
      .from(tripsTable)
      .where(whereClause);

    const tripCount = tripRows.length;
    const tripIds = tripRows.map((t) => t.id);

    let expenseCount = 0;
    if (tripIds.length > 0) {
      const [expAgg] = await db
        .select({ expenseCount: count(dailyExpensesTable.id) })
        .from(dailyExpensesTable)
        .where(
          and(
            inArray(dailyExpensesTable.tripId, tripIds),
            isNull(dailyExpensesTable.deletedAt),
          ),
        );
      expenseCount = expAgg?.expenseCount ?? 0;
    }

    const { buildBatchExcel } = await import("../lib/reportExcel.js");
    const buffer = await buildBatchExcel({
      status: status as string | string[] | undefined,
      from: from as string | undefined,
      to: to as string | undefined,
    });

    try {
      const userId = req.appUser!.id;
      const pendingFilters = {
        from: (from as string | undefined) ?? null,
        to: (to as string | undefined) ?? null,
        statuses,
      };
      const dedupeWindowMs = 60 * 1000;
      const cutoff = new Date(Date.now() - dedupeWindowMs);
      const recentLogs = await db
        .select()
        .from(exportLogsTable)
        .where(
          and(
            eq(exportLogsTable.userId, userId),
            gte(exportLogsTable.exportedAt, cutoff),
          ),
        );
      const isDuplicate = (recentLogs as ExportLog[]).some(
        (row) =>
          row.format === "EXCEL" &&
          JSON.stringify(row.filters) === JSON.stringify(pendingFilters),
      );
      if (!isDuplicate) {
        await db.insert(exportLogsTable).values({
          userId,
          filters: pendingFilters,
          format: "EXCEL",
          tripCount,
          expenseCount,
        });
      }
    } catch (logErr) {
      req.log.warn({ err: logErr }, "Failed to write export log (non-fatal)");
    }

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

router.get("/export/pdf", requireAuth, async (req, res): Promise<void> => {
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
    const statuses = status
      ? Array.isArray(status)
        ? status
        : [status]
      : [];

    const { buildBatchPdf } = await import("../lib/reportPdf.js");
    const { bytes, tripCount, tripIds } = await buildBatchPdf({
      status: status as string | string[] | undefined,
      from: from as string | undefined,
      to: to as string | undefined,
    });

    // No matching trips → respond with a JSON warning the frontend can surface
    // (instead of streaming a cover-only PDF as a broken download).
    if (tripCount === 0) {
      res.status(200).json({ tripCount: 0, error: "No trips match the selected filters" });
      return;
    }

    let expenseCount = 0;
    if (tripIds.length > 0) {
      const [expAgg] = await db
        .select({ expenseCount: count(dailyExpensesTable.id) })
        .from(dailyExpensesTable)
        .where(
          and(
            inArray(dailyExpensesTable.tripId, tripIds),
            isNull(dailyExpensesTable.deletedAt),
          ),
        );
      expenseCount = expAgg?.expenseCount ?? 0;
    }

    try {
      const userId = req.appUser!.id;
      const pendingFilters = {
        from: (from as string | undefined) ?? null,
        to: (to as string | undefined) ?? null,
        statuses,
      };
      const dedupeWindowMs = 60 * 1000;
      const cutoff = new Date(Date.now() - dedupeWindowMs);
      const recentLogs = await db
        .select()
        .from(exportLogsTable)
        .where(
          and(
            eq(exportLogsTable.userId, userId),
            gte(exportLogsTable.exportedAt, cutoff),
          ),
        );
      const isDuplicate = (recentLogs as ExportLog[]).some(
        (row) =>
          row.format === "PDF" &&
          JSON.stringify(row.filters) === JSON.stringify(pendingFilters),
      );
      if (!isDuplicate) {
        await db.insert(exportLogsTable).values({
          userId,
          filters: pendingFilters,
          format: "PDF",
          tripCount,
          expenseCount,
        });
      }
    } catch (logErr) {
      req.log.warn({ err: logErr }, "Failed to write export log (non-fatal)");
    }

    const now = new Date().toISOString().split("T")[0];
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="trips_batch_${now}.pdf"`,
    );
    res.end(Buffer.from(bytes));
  } catch (err) {
    req.log.error({ err }, "Batch PDF export failed");
    res.status(500).json({ error: "Failed to generate batch PDF export" });
  }
});

router.get("/export/history", requireAuth, async (req, res): Promise<void> => {
  const caller = req.appUser!;
  if (!canBatchExport(caller)) {
    res.status(403).json({ error: "Forbidden: FINANCE or ADMIN role required" });
    return;
  }

  const { since, userId: userIdParam } = req.query as Record<string, string | undefined>;

  if (since && !DATE_RE.test(since)) {
    res.status(400).json({ error: "since must be a date in YYYY-MM-DD format" });
    return;
  }

  const isAdmin = caller.role === "ADMIN" || caller.role === "SUPER_ADMIN";

  // Validate optional userId filter
  let filterUserId: number | undefined;
  if (userIdParam !== undefined) {
    const parsed = parseInt(userIdParam, 10);
    if (isNaN(parsed)) {
      res.status(400).json({ error: "userId must be a numeric id" });
      return;
    }
    if (!isAdmin && parsed !== caller.id) {
      res.status(403).json({ error: "Forbidden: cannot view another user's export history" });
      return;
    }
    filterUserId = parsed;
  }

  // Trim rows older than the retention window (non-fatal)
  const retentionCutoff = new Date();
  retentionCutoff.setDate(retentionCutoff.getDate() - EXPORT_LOG_RETENTION_DAYS);
  try {
    await db.delete(exportLogsTable).where(lt(exportLogsTable.exportedAt, retentionCutoff));
  } catch (trimErr) {
    req.log.warn({ err: trimErr }, "Failed to trim export logs (non-fatal)");
  }

  try {
    const historyConditions = [];
    if (!isAdmin) {
      historyConditions.push(eq(exportLogsTable.userId, caller.id));
    } else if (filterUserId !== undefined) {
      historyConditions.push(eq(exportLogsTable.userId, filterUserId));
    }
    if (since) historyConditions.push(gte(exportLogsTable.exportedAt, new Date(since)));
    const historyWhere = historyConditions.length
      ? and(...(historyConditions as [ReturnType<typeof eq>, ...ReturnType<typeof eq>[]]))
      : undefined;

    const rows = await db
      .select({
        id: exportLogsTable.id,
        userId: exportLogsTable.userId,
        exportedAt: exportLogsTable.exportedAt,
        filters: exportLogsTable.filters,
        format: exportLogsTable.format,
        tripCount: exportLogsTable.tripCount,
        expenseCount: exportLogsTable.expenseCount,
        fullName: usersTable.fullName,
        employeeCode: usersTable.employeeCode,
      })
      .from(exportLogsTable)
      .leftJoin(usersTable, eq(exportLogsTable.userId, usersTable.id))
      .where(historyWhere)
      .orderBy(desc(exportLogsTable.exportedAt))
      .limit(50);

    const response = rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      exportedAt: r.exportedAt,
      filters: r.filters,
      format: r.format,
      tripCount: r.tripCount,
      expenseCount: r.expenseCount,
      displayName: r.employeeCode
        ? `${r.fullName} (${r.employeeCode})`
        : (r.fullName ?? null),
    }));

    res.json(response);
  } catch (err) {
    req.log.error({ err }, "Export history fetch failed");
    res.status(500).json({ error: "Failed to fetch export history" });
  }
});

export default router;
