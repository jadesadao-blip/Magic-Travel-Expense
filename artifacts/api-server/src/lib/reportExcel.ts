import ExcelJS from "exceljs";
import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  exchangeLogsTable,
  tripSettlementsTable,
  advanceCashRecordsTable,
} from "@workspace/db";
import { eq, asc, and, isNull, gte, lte, inArray } from "drizzle-orm";
import { spentByCategories } from "./tripData";

export interface BatchExcelFilters {
  status?: string | string[];
  from?: string;
  to?: string;
}

function fmt(n: number | null | undefined): number {
  return Math.round((n ?? 0) * 100) / 100;
}

function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return "";
  if (typeof d === "string") return d.split("T")[0];
  return d.toISOString().split("T")[0];
}

function headerStyle(worksheet: ExcelJS.Worksheet, row: ExcelJS.Row): void {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E3859" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFAAAAAA" } },
    };
  });
  row.height = 18;
}

function autoFitColumns(worksheet: ExcelJS.Worksheet): void {
  worksheet.columns.forEach((col) => {
    let maxLen = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const v = cell.value?.toString() ?? "";
      if (v.length > maxLen) maxLen = v.length;
    });
    col.width = Math.min(maxLen + 4, 50);
  });
}

export async function buildTripExcel(tripId: number): Promise<Buffer> {
  // ── Fetch all data ─────────────────────────────────────────────────────────
  const [tripRow] = await db
    .select({ trip: tripsTable, ownerName: usersTable.fullName })
    .from(tripsTable)
    .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
    .where(eq(tripsTable.id, tripId));

  if (!tripRow) throw new Error("Trip not found");
  const { trip, ownerName } = tripRow;

  const [categories, expenses, exchangeLogs, settlementRows, advanceRows] =
    await Promise.all([
      db.select().from(budgetCategoriesTable)
        .where(eq(budgetCategoriesTable.tripId, tripId))
        .orderBy(asc(budgetCategoriesTable.id)),
      db.select({ exp: dailyExpensesTable, catName: budgetCategoriesTable.categoryName })
        .from(dailyExpensesTable)
        .leftJoin(budgetCategoriesTable, eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id))
        .where(and(eq(dailyExpensesTable.tripId, tripId), isNull(dailyExpensesTable.deletedAt)))
        .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id)),
      db.select().from(exchangeLogsTable)
        .where(eq(exchangeLogsTable.tripId, tripId))
        .orderBy(asc(exchangeLogsTable.exchangeDate)),
      db.select().from(tripSettlementsTable)
        .where(eq(tripSettlementsTable.tripId, tripId))
        .limit(1),
      db.select({ rec: advanceCashRecordsTable, givenByName: usersTable.fullName })
        .from(advanceCashRecordsTable)
        .leftJoin(usersTable, eq(advanceCashRecordsTable.givenById, usersTable.id))
        .where(eq(advanceCashRecordsTable.tripId, tripId))
        .orderBy(asc(advanceCashRecordsTable.givenAt)),
    ]);

  const spentMap = await spentByCategories(tripId);

  const totalBudget = categories.reduce((s, c) => s + c.allocatedAmount * (c.rateSnapshot ?? 1), 0);
  const totalSpent = expenses.reduce((s, e) => s + e.exp.amountLak, 0);
  const totalAdvance = advanceRows.reduce((s, r) => s + r.rec.amountLak, 0);
  const remainingAdvance = totalAdvance - totalSpent;
  const settlement = settlementRows[0] ?? null;

  // ── Workbook ──────────────────────────────────────────────────────────────
  const wb = new ExcelJS.Workbook();
  wb.creator = "Magic Expense Tracker";
  wb.created = new Date();

  // ── Sheet 1: Summary ──────────────────────────────────────────────────────
  const ws1 = wb.addWorksheet("Summary");

  // Trip info block
  const infoRows: [string, string | number][] = [
    ["Trip Name", trip.tripName],
    ["Project Code", trip.projectCode ?? "AIDC"],
    ["Owner", ownerName],
    ["Destination", trip.destination ?? ""],
    ["Start Date", fmtDate(trip.startDate)],
    ["End Date", fmtDate(trip.endDate)],
    ["Base Currency", trip.baseCurrency],
    ["Status", trip.status],
    ["Total Budget (LAK)", fmt(totalBudget)],
    ["Total Spent (LAK)", fmt(totalSpent)],
    ["Balance (LAK)", fmt(totalBudget - totalSpent)],
    ["Total Advance (LAK)", fmt(totalAdvance)],
    ["Advance Remaining (LAK)", fmt(remainingAdvance)],
    ["Settlement Amount (LAK)", settlement ? fmt(settlement.settlementAmount) : ""],
    ["Payment Method", settlement?.paymentMethod ?? ""],
    ["Bank Reference", settlement?.bankReference ?? ""],
  ];

  for (const [label, value] of infoRows) {
    const row = ws1.addRow([label, value]);
    row.getCell(1).font = { bold: true };
    row.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0F2F8" } };
    row.getCell(2).numFmt = typeof value === "number" ? "#,##0" : "@";
  }

  ws1.addRow([]);
  ws1.addRow(["Budget vs Actual"]).getCell(1).font = { bold: true, size: 12 };
  ws1.addRow([]);

  const budgetHeaders = ws1.addRow(["Category", "Sub-Item", "Currency", "Allocated", "Allocated (LAK)", "Spent (LAK)", "Remaining (LAK)", "Status"]);
  headerStyle(ws1, budgetHeaders);
  ws1.views = [{ state: "frozen", ySplit: budgetHeaders.number }];

  let sumAllocLak = 0, sumSpent = 0;
  for (const cat of categories) {
    const allocLak = cat.allocatedAmount * (cat.rateSnapshot ?? 1);
    const spent = spentMap.get(cat.id) ?? 0;
    const rem = allocLak - spent;
    sumAllocLak += allocLak;
    sumSpent += spent;

    const r = ws1.addRow([
      cat.categoryName,
      cat.subItem ?? "",
      cat.currency,
      fmt(cat.allocatedAmount),
      fmt(allocLak),
      fmt(spent),
      fmt(rem),
      rem < 0 ? "OVER BUDGET" : "OK",
    ]);
    r.getCell(4).numFmt = "#,##0";
    r.getCell(5).numFmt = "#,##0";
    r.getCell(6).numFmt = "#,##0";
    r.getCell(7).numFmt = "#,##0";
    if (rem < 0) {
      r.getCell(7).font = { color: { argb: "FFCC0000" } };
      r.getCell(8).font = { color: { argb: "FFCC0000" }, bold: true };
    }
  }

  const totRow = ws1.addRow(["TOTAL", "", "", "", fmt(sumAllocLak), fmt(sumSpent), fmt(sumAllocLak - sumSpent), ""]);
  totRow.font = { bold: true };
  totRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EBF5" } };
  totRow.getCell(5).numFmt = "#,##0";
  totRow.getCell(6).numFmt = "#,##0";
  totRow.getCell(7).numFmt = "#,##0";

  ws1.getColumn(1).width = 28;
  ws1.getColumn(2).width = 20;
  autoFitColumns(ws1);

  // ── Sheet 2: Expenses ─────────────────────────────────────────────────────
  const ws2 = wb.addWorksheet("Expenses");

  const expHeaders = ws2.addRow([
    "Date", "Description", "Category", "Amount Paid", "Currency",
    "Exchange Rate", "Amount (LAK)", "Budget Amount", "No Bill",
    "Room Type", "Recorded By", "Remark",
  ]);
  headerStyle(ws2, expHeaders);

  ws2.views = [{ state: "frozen", ySplit: 1 }];

  for (const { exp, catName } of expenses) {
    const r = ws2.addRow([
      fmtDate(exp.expenseDate),
      exp.description,
      catName ?? "",
      fmt(exp.amountPaid),
      exp.currency,
      fmt(exp.exchangeRate),
      fmt(exp.amountLak),
      exp.budgetAmount != null ? fmt(exp.budgetAmount) : "",
      exp.isNoBill ? "Yes" : "No",
      exp.roomType ?? "",
      exp.recordedBy ?? "",
      exp.remark ?? "",
    ]);
    r.getCell(4).numFmt = "#,##0.00";
    r.getCell(6).numFmt = "#,##0.00";
    r.getCell(7).numFmt = "#,##0";
    if (exp.budgetAmount != null) r.getCell(8).numFmt = "#,##0";
    if (exp.isNoBill) r.getCell(9).font = { color: { argb: "FFCC6600" } };
  }

  autoFitColumns(ws2);

  // ── Sheet 3: Exchange Logs ────────────────────────────────────────────────
  const ws3 = wb.addWorksheet("Exchange Logs");

  const logHeaders = ws3.addRow([
    "Date", "From Currency", "From Amount", "To Currency", "To Amount",
    "Exchange Rate", "Notes",
  ]);
  headerStyle(ws3, logHeaders);
  ws3.views = [{ state: "frozen", ySplit: 1 }];

  for (const log of exchangeLogs) {
    const r = ws3.addRow([
      fmtDate(log.exchangeDate),
      log.fromCurrency,
      fmt(log.fromAmount),
      log.toCurrency,
      fmt(log.toAmount),
      fmt(log.exchangeRate),
      log.notes ?? "",
    ]);
    r.getCell(3).numFmt = "#,##0.00";
    r.getCell(5).numFmt = "#,##0.00";
    r.getCell(6).numFmt = "#,##0.00";
  }

  autoFitColumns(ws3);

  // ── Sheet 4: Advance Records ──────────────────────────────────────────────
  const ws4 = wb.addWorksheet("Advance Records");

  const advHeaders = ws4.addRow([
    "Date", "Given By", "Amount", "Currency", "Amount (LAK)", "Note",
  ]);
  headerStyle(ws4, advHeaders);
  ws4.views = [{ state: "frozen", ySplit: 1 }];

  for (const { rec, givenByName } of advanceRows) {
    const r = ws4.addRow([
      fmtDate(rec.givenAt),
      givenByName ?? "",
      fmt(rec.amount),
      rec.currency,
      fmt(rec.amountLak),
      rec.note ?? "",
    ]);
    r.getCell(3).numFmt = "#,##0.00";
    r.getCell(5).numFmt = "#,##0";
  }

  if (advanceRows.length > 0) {
    const totalRow = ws4.addRow([
      "TOTAL", "", "", "", fmt(totalAdvance), "",
    ]);
    totalRow.font = { bold: true };
    totalRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EBF5" } };
    totalRow.getCell(5).numFmt = "#,##0";
  }

  autoFitColumns(ws4);

  // ── Serialize ─────────────────────────────────────────────────────────────
  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function buildBatchExcel(filters: BatchExcelFilters = {}): Promise<Buffer> {
  const { status, from, to } = filters;

  // ── Fetch matching trips ───────────────────────────────────────────────────
  const conditions = [];
  if (status) {
    const statuses = Array.isArray(status) ? status : [status];
    conditions.push(inArray(tripsTable.status, statuses));
  }
  if (from) conditions.push(gte(tripsTable.startDate, from));
  if (to) conditions.push(lte(tripsTable.endDate, to));

  const tripRows = await db
    .select({ trip: tripsTable, ownerName: usersTable.fullName })
    .from(tripsTable)
    .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
    .where(conditions.length ? and(...(conditions as [ReturnType<typeof eq>, ...ReturnType<typeof eq>[]])) : undefined)
    .orderBy(asc(tripsTable.startDate), asc(tripsTable.id));

  // ── Workbook ──────────────────────────────────────────────────────────────
  const wb = new ExcelJS.Workbook();
  wb.creator = "Magic Expense Tracker";
  wb.created = new Date();

  // ── Sheet 1: Summary (all trips) ──────────────────────────────────────────
  const wsSummary = wb.addWorksheet("Summary");

  const summaryHeaders = wsSummary.addRow([
    "Trip Name", "Owner", "Destination", "Start Date", "End Date",
    "Status", "Base Currency", "Total Budget (LAK)", "Total Spent (LAK)", "Balance (LAK)",
  ]);
  headerStyle(wsSummary, summaryHeaders);
  wsSummary.views = [{ state: "frozen", ySplit: 1 }];

  // ── Per-trip data ─────────────────────────────────────────────────────────
  for (const { trip, ownerName } of tripRows) {
    const expenses = await db
      .select({ exp: dailyExpensesTable, catName: budgetCategoriesTable.categoryName })
      .from(dailyExpensesTable)
      .leftJoin(budgetCategoriesTable, eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id))
      .where(and(eq(dailyExpensesTable.tripId, trip.id), isNull(dailyExpensesTable.deletedAt)))
      .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id));

    const categories = await db.select().from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, trip.id));

    const advanceRows = await db
      .select({ rec: advanceCashRecordsTable, givenByName: usersTable.fullName })
      .from(advanceCashRecordsTable)
      .leftJoin(usersTable, eq(advanceCashRecordsTable.givenById, usersTable.id))
      .where(eq(advanceCashRecordsTable.tripId, trip.id))
      .orderBy(asc(advanceCashRecordsTable.givenAt));

    const totalBudget = categories.reduce((s, c) => s + c.allocatedAmount * (c.rateSnapshot ?? 1), 0);
    const totalSpent = expenses.reduce((s, e) => s + e.exp.amountLak, 0);
    const balance = totalBudget - totalSpent;
    const totalAdvance = advanceRows.reduce((s, r) => s + r.rec.amountLak, 0);
    const remainingAdvance = totalAdvance - totalSpent;

    // Summary row
    const sr = wsSummary.addRow([
      trip.tripName,
      ownerName,
      trip.destination ?? "",
      fmtDate(trip.startDate),
      fmtDate(trip.endDate),
      trip.status,
      trip.baseCurrency,
      fmt(totalBudget),
      fmt(totalSpent),
      fmt(balance),
    ]);
    sr.getCell(8).numFmt = "#,##0";
    sr.getCell(9).numFmt = "#,##0";
    sr.getCell(10).numFmt = "#,##0";
    if (balance < 0) {
      sr.getCell(10).font = { color: { argb: "FFCC0000" } };
    }

    // Per-trip expenses sheet — name capped at 31 chars (Excel limit)
    const sheetName = `${trip.id}_${trip.tripName}`
      .replace(/[*?:/\\[\]]/g, "_")
      .substring(0, 31);

    const wsTrip = wb.addWorksheet(sheetName);

    // Trip info header block
    const tripInfoRows: [string, string | number][] = [
      ["Trip Name", trip.tripName],
      ["Owner", ownerName],
      ["Destination", trip.destination ?? ""],
      ["Start Date", fmtDate(trip.startDate)],
      ["End Date", fmtDate(trip.endDate)],
      ["Status", trip.status],
      ["Total Budget (LAK)", fmt(totalBudget)],
      ["Total Spent (LAK)", fmt(totalSpent)],
      ["Balance (LAK)", fmt(balance)],
      ["Total Advance (LAK)", fmt(totalAdvance)],
      ["Advance Remaining (LAK)", fmt(remainingAdvance)],
    ];
    for (const [label, value] of tripInfoRows) {
      const row = wsTrip.addRow([label, value]);
      row.getCell(1).font = { bold: true };
      row.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0F2F8" } };
      row.getCell(2).numFmt = typeof value === "number" ? "#,##0" : "@";
    }

    wsTrip.addRow([]);

    const expHeaders = wsTrip.addRow([
      "Date", "Description", "Category", "Amount Paid", "Currency",
      "Exchange Rate", "Amount (LAK)", "Budget Amount", "No Bill",
      "Room Type", "Recorded By", "Remark",
    ]);
    headerStyle(wsTrip, expHeaders);
    wsTrip.views = [{ state: "frozen", ySplit: expHeaders.number }];

    for (const { exp, catName } of expenses) {
      const r = wsTrip.addRow([
        fmtDate(exp.expenseDate),
        exp.description,
        catName ?? "",
        fmt(exp.amountPaid),
        exp.currency,
        fmt(exp.exchangeRate),
        fmt(exp.amountLak),
        exp.budgetAmount != null ? fmt(exp.budgetAmount) : "",
        exp.isNoBill ? "Yes" : "No",
        exp.roomType ?? "",
        exp.recordedBy ?? "",
        exp.remark ?? "",
      ]);
      r.getCell(4).numFmt = "#,##0.00";
      r.getCell(6).numFmt = "#,##0.00";
      r.getCell(7).numFmt = "#,##0";
      if (exp.budgetAmount != null) r.getCell(8).numFmt = "#,##0";
      if (exp.isNoBill) r.getCell(9).font = { color: { argb: "FFCC6600" } };
    }

    autoFitColumns(wsTrip);
  }

  autoFitColumns(wsSummary);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
