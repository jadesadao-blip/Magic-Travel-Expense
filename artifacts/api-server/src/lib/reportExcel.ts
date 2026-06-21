import ExcelJS from "exceljs";
import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  advanceCashRecordsTable,
} from "@workspace/db";
import { eq, asc, and, isNull, gte, lte, inArray } from "drizzle-orm";
import { buildTripReportModel, type TripReportModel } from "./reportModel";
import { lakInWords } from "./laoNumber";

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

// ── AIDC template constants ───────────────────────────────────────────────────
const LAK_FMT = "#,##0";
const FCY_FMT = "#,##0.00";

const THIN: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFB0B0B0" } },
  left: { style: "thin", color: { argb: "FFB0B0B0" } },
  bottom: { style: "thin", color: { argb: "FFB0B0B0" } },
  right: { style: "thin", color: { argb: "FFB0B0B0" } },
};

function stripRoman(name: string): string {
  return (name ?? "").replace(/^(VI|IV|V|III|II|I)\.\s*/, "").trim();
}

function levelLabel(levelNumber: number, levelName: string, role: string): string {
  let label = levelNumber > 0 ? `L${levelNumber}` : levelName || "";
  if (levelNumber === 8) label += " (ປະທານ)";
  else if (role) label += ` (${role})`;
  return label.trim();
}

/**
 * Single-trip export — redesigned to match the official AIDC company template.
 * Sheet 1 "ແຜນງົບ & ສະສາງ" holds the government/company header, the I–VI budget
 * vs actual plan and the running cash-clearing ledger. Sheet 2 is the no-bill
 * payment certificate.
 */
export async function buildTripExcel(tripId: number): Promise<Buffer> {
  const model = await buildTripReportModel(tripId);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Magic Travel Expense Manager";
  wb.created = new Date();

  buildPlanSheet(wb, model);
  buildCertificateSheet(wb, model);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function addCompanyHeader(
  ws: ExcelJS.Worksheet,
  model: TripReportModel,
  lastCol: number,
): void {
  const { company } = model;
  const center = { horizontal: "center", vertical: "middle" } as const;
  const right = { horizontal: "right" } as const;

  const merged = (text: string, align: typeof center | typeof right, bold = false): void => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, lastCol);
    const cell = row.getCell(1);
    cell.alignment = align;
    if (bold) cell.font = { bold: true };
  };

  merged("ສາທາລະນະລັດ ປະຊາທິປະໄຕ ປະຊາຊົນລາວ", center, true);
  merged("ສັນຕິພາບ ເອກະລາດ ປະຊາທິປະໄຕ ເອກະພາບ ວັດທະນາຖາວອນ", center);
  merged("--------==== oOo ====--------", center);
  ws.addRow([]);
  merged(company.companyName, right, true);
  merged(company.companyAddress, right);
  merged(`ໂທ: ${company.companyPhone}   ແຟັກ: ${company.companyFax}`, right);
}

function buildPlanSheet(wb: ExcelJS.Workbook, model: TripReportModel): void {
  const { trip, projectCode, destination, fcy, convert, participants, sections, advancesByCurrency, multiCurrencyLedger, ledgerCurrencies, totals, days } = model;
  const LAST_COL = 12;
  const ws = wb.addWorksheet("ແຜນງົບ & ສະສາງ");

  addCompanyHeader(ws, model, LAST_COL);

  // Project / task lines
  const projRow = ws.addRow([`ໂຄງການ: ${projectCode || "-"}`]);
  ws.mergeCells(projRow.number, 1, projRow.number, LAST_COL);
  projRow.getCell(1).font = { bold: true };

  const taskRow = ws.addRow([
    `ໜ້າວຽກ: ເດີນທາງ${destination || "-"} ໃນວັນທີ ${fmtDate(trip.startDate)} – ${fmtDate(trip.endDate)}`,
  ]);
  ws.mergeCells(taskRow.number, 1, taskRow.number, LAST_COL);

  const titleRow = ws.addRow(["ແຜນງົບປະມານ ແລະ ສະສາງ"]);
  ws.mergeCells(titleRow.number, 1, titleRow.number, LAST_COL);
  titleRow.getCell(1).alignment = { horizontal: "center" };
  titleRow.getCell(1).font = { bold: true, size: 13 };
  ws.addRow([]);

  // ── Two-row table header ────────────────────────────────────────────────────
  const top = ws.addRow(["ລ/ດ", "ເນື້ອໃນ", "ມູນຄ່າງົບປະມານ", "", "", "ມູນຄ່າຈ່າຍຕົວຈິງ", "", "", "ມູນຄ່າຍັງເຫຼືອ", "", "", "ໝາຍເຫດ"]);
  const sub = ws.addRow(["", "", "LAK", fcy, "USD", "LAK", fcy, "USD", "LAK", fcy, "USD", ""]);
  const t = top.number;
  ws.mergeCells(t, 1, t + 1, 1); // ລ/ດ
  ws.mergeCells(t, 2, t + 1, 2); // ເນື້ອໃນ
  ws.mergeCells(t, 3, t, 5); // budget group
  ws.mergeCells(t, 6, t, 8); // actual group
  ws.mergeCells(t, 9, t, 11); // remaining group
  ws.mergeCells(t, 12, t + 1, 12); // note
  for (const row of [top, sub]) {
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E3859" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = THIN;
    });
    row.height = 16;
  }

  // ── Row builders ────────────────────────────────────────────────────────────
  const tot = { bL: 0, bF: 0, bU: 0, aL: 0, aF: 0, aU: 0, rL: 0, rF: 0, rU: 0 };

  const triple = (row: ExcelJS.Row, start: number, lak: number): void => {
    const f = convert.fromLak(lak, fcy);
    const u = convert.fromLak(lak, "USD");
    const set = (c: number, v: number, numFmt: string) => {
      const cell = row.getCell(c);
      cell.value = numFmt === LAK_FMT ? Math.round(v) : fmt(v);
      cell.numFmt = numFmt;
      cell.border = THIN;
    };
    set(start, lak, LAK_FMT);
    set(start + 1, f, FCY_FMT);
    set(start + 2, u, FCY_FMT);
  };

  const dataRow = (idx: string | number, content: string, budgetLak: number, actualLak: number, note = ""): void => {
    const remLak = budgetLak - actualLak;
    const row = ws.addRow([idx, content, 0, 0, 0, 0, 0, 0, 0, 0, 0, note]);
    triple(row, 3, budgetLak);
    triple(row, 6, actualLak);
    triple(row, 9, remLak);
    row.getCell(1).alignment = { horizontal: "center" };
    row.getCell(1).border = THIN;
    row.getCell(2).alignment = { wrapText: true };
    row.getCell(2).border = THIN;
    row.getCell(12).border = THIN;
    tot.bL += budgetLak; tot.bF += convert.fromLak(budgetLak, fcy); tot.bU += convert.fromLak(budgetLak, "USD");
    tot.aL += actualLak; tot.aF += convert.fromLak(actualLak, fcy); tot.aU += convert.fromLak(actualLak, "USD");
    tot.rL += remLak; tot.rF += convert.fromLak(remLak, fcy); tot.rU += convert.fromLak(remLak, "USD");
  };

  const sectionHeader = (roman: string, title: string): void => {
    const row = ws.addRow([roman, title, "", "", "", "", "", "", "", "", "", ""]);
    for (let c = 1; c <= LAST_COL; c++) {
      row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EBF5" } };
      row.getCell(c).border = THIN;
    }
    row.getCell(1).font = { bold: true };
    row.getCell(1).alignment = { horizontal: "center" };
    row.getCell(2).font = { bold: true };
  };

  const getSection = (i: number) => sections.find((s) => s.index === i);
  const nights = Math.max(days - 1, 0);

  // Section I — Airfare (from budget categories + actual expenses)
  sectionHeader("I", "ຄ່າປີ້ຍົນໄປ-ກັບ");
  const secI = getSection(1);
  if (secI && secI.rows.length > 0) {
    secI.rows.forEach((r, i) => dataRow(i + 1, r.subItem || stripRoman(r.categoryName), r.budgetLak, r.actualLak));
  } else {
    participants.forEach((p, i) => dataRow(i + 1, `${p.fullName} (ໄປ-ກັບ)`, 0, 0));
  }

  // Section II — Per-diem (computed per participant)
  sectionHeader("II", "ອັດຕາກິນຂອງພະນັກງານ");
  participants.forEach((p, i) => {
    const budgetLak =
      p.perDiemCurrency === "USD" ? p.perDiemTotal * convert.rateOf("USD") : p.perDiemTotal;
    const content = `${p.fullName} (${levelLabel(p.levelNumber, p.levelName, p.role)}) ເດີນທາງ ${fmtDate(trip.startDate)}–${fmtDate(trip.endDate)} ${p.perDiemFormula}`;
    dataRow(i + 1, content, budgetLak, budgetLak);
  });

  // Section III — Accommodation (computed per participant/room)
  sectionHeader("III", "ຄ່າທີ່ພັກ ຂອງພະນັກງານ");
  participants.forEach((p, i) => {
    const accomLak = p.accommodationPerNightLak * nights;
    const rateStr =
      p.accommodationCurrency === "USD"
        ? `${p.accommodationRateNative}$`
        : `${Math.round(p.accommodationRateNative).toLocaleString()}₭`;
    const content = `${p.fullName} ເດີນທາງ ${fmtDate(trip.startDate)}–${fmtDate(trip.endDate)}, ອັດຕາ 1ມື້=${rateStr} × ${nights}ຄືນ`;
    dataRow(i + 1, content, accomLak, accomLak);
  });

  // Section IV — Visa (from budget categories)
  sectionHeader("IV", "ຄ່າວີຊ່າ");
  const secIV = getSection(4);
  if (secIV && secIV.rows.length > 0) {
    secIV.rows.forEach((r, i) => dataRow(i + 1, r.subItem || stripRoman(r.categoryName), r.budgetLak, r.actualLak));
  }

  // Section V — Reserve / ເງິນແຮ (from budget categories, else advances)
  sectionHeader("V", "ເງິນແຮ");
  const secV = getSection(5);
  if (secV && secV.rows.length > 0) {
    secV.rows.forEach((r, i) => dataRow(i + 1, r.subItem || stripRoman(r.categoryName), r.budgetLak, r.actualLak));
  } else if (advancesByCurrency.length > 0) {
    advancesByCurrency.forEach((a, i) =>
      dataRow(i + 1, `ເງິນແຮ ${a.currency} ${fmt(a.amount).toLocaleString()}`, a.amountLak, 0),
    );
  }

  // ── Total row ───────────────────────────────────────────────────────────────
  const totalRow = ws.addRow([
    "", "ລວມທັງໝົດ",
    Math.round(tot.bL), fmt(tot.bF), fmt(tot.bU),
    Math.round(tot.aL), fmt(tot.aF), fmt(tot.aU),
    Math.round(tot.rL), fmt(tot.rF), fmt(tot.rU),
    "",
  ]);
  totalRow.eachCell((cell, c) => {
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD7DCEC" } };
    cell.border = THIN;
    if (c === 3 || c === 6 || c === 9) cell.numFmt = LAK_FMT;
    else if (c > 3) cell.numFmt = FCY_FMT;
  });

  // ── Section VI — Multi-currency cash-clearing ledger ────────────────────────
  ws.addRow([]);
  const nCur = ledgerCurrencies.length;
  const ledgerLastCol = Math.max(3 + nCur * 3, LAST_COL);
  const vi = ws.addRow(["VI", "ສະສາງເງິນແຮ"]);
  if (ledgerLastCol > 2) ws.mergeCells(vi.number, 2, vi.number, ledgerLastCol);
  vi.getCell(1).font = { bold: true };
  vi.getCell(2).font = { bold: true };

  if (nCur === 0) {
    const r = ws.addRow(["", "", "ບໍ່ມີລາຍການ"]);
    r.getCell(3).alignment = { horizontal: "left" };
  } else {
    // Top header row: ລ/ດ | ວັນທີ | ລາຍລະອຽດ | [currency group x N]
    const lhValues: (string | number)[] = ["ລ/ດ", "ວັນທີ", "ລາຍລະອຽດ"];
    ledgerCurrencies.forEach((c) => { lhValues.push(c, "", ""); });
    const lh = ws.addRow(lhValues);
    // Merge the three sub-columns for each currency into one header cell.
    ledgerCurrencies.forEach((_, i) => {
      const startCol = 4 + i * 3;
      ws.mergeCells(lh.number, startCol, lh.number, startCol + 2);
    });
    for (let c = 1; c <= 3 + nCur * 3; c++) {
      const cell = lh.getCell(c);
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E3859" } };
      cell.alignment = { horizontal: "center" };
      cell.border = THIN;
    }

    // Sub-header row: blank | blank | blank | [ເຂົ້າ | ອອກ | ຍອດ] x N
    const subValues: (string | number)[] = ["", "", ""];
    ledgerCurrencies.forEach(() => { subValues.push("ເຂົ້າ", "ອອກ", "ຍອດ"); });
    const sh = ws.addRow(subValues);
    for (let c = 1; c <= 3 + nCur * 3; c++) {
      const cell = sh.getCell(c);
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3A4A70" } };
      cell.alignment = { horizontal: "center" };
      cell.border = THIN;
    }

    // Data rows
    multiCurrencyLedger.forEach((row, i) => {
      const vals: (string | number | null)[] = [i + 1, row.date, row.description];
      ledgerCurrencies.forEach((c) => {
        const delta = row.deltas[c] ?? 0;
        const inAmt = delta > 0 ? delta : null;
        const outAmt = delta < 0 ? -delta : null;
        const bal = row.snapshot[c] ?? 0;
        vals.push(inAmt, outAmt, bal);
      });
      const r = ws.addRow(vals);
      r.getCell(1).alignment = { horizontal: "center" };
      // Format numeric cells
      ledgerCurrencies.forEach((c, ci) => {
        const isLak = c === "LAK";
        const numFmt = isLak ? LAK_FMT : FCY_FMT;
        const baseCol = 4 + ci * 3;
        for (let offset = 0; offset < 3; offset++) {
          const cell = r.getCell(baseCol + offset);
          if (cell.value != null) cell.numFmt = numFmt;
        }
      });
      for (let c = 1; c <= 3 + nCur * 3; c++) r.getCell(c).border = THIN;
    });

    // Summary row: ຍອດຄົງເຫຼືອ with terminal balances
    const lastRow = multiCurrencyLedger[multiCurrencyLedger.length - 1];
    const summaryVals: (string | number | null)[] = ["", "", "ຍອດຄົງເຫຼືອ"];
    ledgerCurrencies.forEach((c) => {
      const bal = lastRow?.snapshot[c] ?? 0;
      summaryVals.push(null, null, bal);
    });
    const sr = ws.addRow(summaryVals);
    sr.getCell(3).font = { bold: true };
    sr.getCell(3).alignment = { horizontal: "right" };
    ledgerCurrencies.forEach((c, ci) => {
      const isLak = c === "LAK";
      const numFmt = isLak ? LAK_FMT : FCY_FMT;
      const balCell = sr.getCell(3 + ci * 3 + 3);
      if (balCell.value != null) {
        balCell.numFmt = numFmt;
        balCell.font = { bold: true };
      }
      for (let offset = 0; offset < 3; offset++) {
        const cell = sr.getCell(4 + ci * 3 + offset);
        cell.border = THIN;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD7DCEC" } };
      }
    });
    for (let c = 1; c <= 3; c++) {
      sr.getCell(c).border = THIN;
      sr.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD7DCEC" } };
    }
  }

  // ── Signature footer ────────────────────────────────────────────────────────
  ws.addRow([]);
  ws.addRow([]);
  const sig = ws.addRow(["ຜູ້ຢັ້ງຢືນ", "", "", "", "ພະແນກການເງິນ", "", "", "", "ຜູ້ສະຫຼຸບ", "", "", ""]);
  sig.getCell(1).alignment = { horizontal: "center" };
  sig.getCell(5).alignment = { horizontal: "center" };
  sig.getCell(9).alignment = { horizontal: "center" };
  sig.font = { bold: true };

  // ── Column widths ───────────────────────────────────────────────────────────
  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 46;
  // Col 3 is description for the ledger; budget table uses cols 3–12.
  ws.getColumn(3).width = 30;
  const totalDataCols = Math.max(LAST_COL, 3 + nCur * 3);
  for (let c = 4; c <= totalDataCols; c++) ws.getColumn(c).width = 14;

  void totals;
}

function buildCertificateSheet(wb: ExcelJS.Workbook, model: TripReportModel): void {
  const { fcy, convert, noBillExpenses } = model;
  const LAST_COL = 7;
  const ws = wb.addWorksheet("ໃບຢັ້ງຢືນ (ບໍ່ມີໃບບິນ)");

  addCompanyHeader(ws, model, LAST_COL);

  const titleRow = ws.addRow(["ໃບຢັ້ງຢືນການຈ່າຍເງິນທີ່ບໍ່ມີໃບບິນ"]);
  ws.mergeCells(titleRow.number, 1, titleRow.number, LAST_COL);
  titleRow.getCell(1).alignment = { horizontal: "center" };
  titleRow.getCell(1).font = { bold: true, size: 13 };
  ws.addRow([]);

  const head = ws.addRow(["ລ/ດ", "ລາຍການ", "ພາກສ່ວນ/ຕຳແໜ່ງ", "LAK", fcy, "USD", "ໝາຍເຫດ"]);
  headerStyle(ws, head);
  head.eachCell((cell) => (cell.border = THIN));

  let totalLak = 0;
  if (noBillExpenses.length === 0) {
    const r = ws.addRow(["", "ບໍ່ມີລາຍການທີ່ບໍ່ມີໃບບິນ", "", "", "", "", ""]);
    ws.mergeCells(r.number, 2, r.number, LAST_COL);
  } else {
    noBillExpenses.forEach((e, i) => {
      const lak = e.amountLak;
      totalLak += lak;
      const r = ws.addRow([
        i + 1,
        e.description,
        e.remark ?? "",
        Math.round(lak),
        fmt(convert.fromLak(lak, fcy)),
        fmt(convert.fromLak(lak, "USD")),
        e.currency,
      ]);
      r.getCell(1).alignment = { horizontal: "center" };
      r.getCell(4).numFmt = LAK_FMT;
      r.getCell(5).numFmt = FCY_FMT;
      r.getCell(6).numFmt = FCY_FMT;
      for (let c = 1; c <= LAST_COL; c++) r.getCell(c).border = THIN;
    });
  }

  const totalRow = ws.addRow([
    "",
    "ລວມທັງໝົດ",
    "",
    Math.round(totalLak),
    fmt(convert.fromLak(totalLak, fcy)),
    fmt(convert.fromLak(totalLak, "USD")),
    "",
  ]);
  totalRow.eachCell((cell, c) => {
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD7DCEC" } };
    cell.border = THIN;
    if (c === 4) cell.numFmt = LAK_FMT;
    if (c === 5 || c === 6) cell.numFmt = FCY_FMT;
  });

  const wordsRow = ws.addRow([`ຂຽນເປັນໂຕໜັງສື: ${lakInWords(totalLak)}`]);
  ws.mergeCells(wordsRow.number, 1, wordsRow.number, LAST_COL);
  wordsRow.getCell(1).font = { italic: true };

  ws.addRow([]);
  ws.addRow([]);
  const sig = ws.addRow(["ຜູ້ຢັ້ງຢືນ", "", "ພະແນກການເງິນ", "", "", "ຜູ້ສະຫຼຸບ", ""]);
  sig.getCell(1).alignment = { horizontal: "center" };
  sig.getCell(3).alignment = { horizontal: "center" };
  sig.getCell(6).alignment = { horizontal: "center" };
  sig.font = { bold: true };

  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 34;
  ws.getColumn(3).width = 22;
  ws.getColumn(4).width = 16;
  ws.getColumn(5).width = 16;
  ws.getColumn(6).width = 16;
  ws.getColumn(7).width = 14;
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
  wb.creator = "Magic Travel Expense Manager";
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
