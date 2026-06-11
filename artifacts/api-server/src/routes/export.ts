import { Router } from "express";
import { requireAuth } from "../lib/auth";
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
